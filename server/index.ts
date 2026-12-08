import 'dotenv/config';
import { askGemini, testAi } from './gemini.js';
import {
  saveSessionToDb,
  loadSessionsFromDb,
  deleteSessionFromDb,
  testDb,
  saveUserProfile,
  saveChatToDb,
  loadChatsFromDb,
  deleteChatFromDb,
} from './supabase.js';
import express from 'express';
import cors from 'cors';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFile, execSync } from 'node:child_process';
import { promisify } from 'node:util';
import { v4 as uuid } from 'uuid';
import type { ScanSession } from '../src/types/index.js';
import { walkRepoFiles, detectLanguagesAndStacks } from './stackDetector.js';
import { runAllAnalyzers, toSarifReport } from './analyzers.js';
import { createSampleRepoInSandbox } from './sampleRepo.js';
import {
  applyPatchInSandbox,
  ensureGitIdentity,
  fixAllFindingsInSandbox,
  handleAgentPrompt,
  rescanSessionSandbox,
  undoLastSandboxChange,
} from './fixAgent.js';

const execFileAsync = promisify(execFile);
const app = express();
app.set('trust proxy', 1);
app.use(cors());
app.use(express.json({ limit: '5mb' }));

const SANDBOX_ROOT = path.join(os.tmpdir(), 'stackshield-sandboxes');
fs.mkdirSync(SANDBOX_ROOT, { recursive: true });

const sessions = new Map<string, ScanSession>();
const sessionOwners = new Map<string, string>();

function parseRepoInput(raw: string): { owner: string; repoName: string; cloneUrl: string } {
  const cleaned = raw.trim().replace(/\.git$/, '').replace(/\/$/, '');
  if (cleaned.startsWith('http://') || cleaned.startsWith('https://')) {
    const url = new URL(cleaned);
    const parts = url.pathname.split('/').filter(Boolean);
    const owner = parts[0] || 'unknown';
    const repoName = parts[1] || 'repo';
    return { owner, repoName, cloneUrl: `https://github.com/${owner}/${repoName}.git` };
  }
  const parts = cleaned.split('/').filter(Boolean);
  const owner = parts[0] || 'saikushal6900-tech';
  const repoName = parts[1] || 'stack-guardian';
  return { owner, repoName, cloneUrl: `https://github.com/${owner}/${repoName}.git` };
}

// List history sessions
app.get('/api/sessions', async (req, res) => {
  const clientId = String(req.headers['x-client-id'] || '');
  let list = Array.from(sessions.values())
    .filter((s) => clientId && sessionOwners.get(s.id) === clientId)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  if (list.length === 0 && clientId) {
    list = await loadSessionsFromDb(clientId);
    for (const s of list) {
      sessions.set(s.id, s);
      sessionOwners.set(s.id, clientId);
    }
  }
  res.json(list);
});



// Delete a session from history
app.delete('/api/sessions/:id', async (req, res) => {
  const existed = sessions.delete(req.params.id);
  await deleteSessionFromDb(req.params.id);
  if (!existed) return res.status(404).json({ error: 'Session not found' });
  res.json({ ok: true });
});

// Clone & Analyse a GitHub Repo
app.post('/api/scan', async (req, res) => {
  const { repoInput, branch, githubToken } = req.body as { repoInput?: string; branch?: string; githubToken?: string };
  if (!repoInput || !repoInput.trim()) {
    return res.status(400).json({ error: 'Repository URL or owner/repo is required.' });
  }

  const { owner, repoName, cloneUrl } = parseRepoInput(repoInput);
  const token = (githubToken || '').trim();
  const authCloneUrl = token ? cloneUrl.replace('https://', `https://x-access-token:${token}@`) : cloneUrl;
  const targetBranch = (branch || 'main').trim();
  const id = uuid();
  const sandboxPath = path.join(SANDBOX_ROOT, id);
  fs.mkdirSync(sandboxPath, { recursive: true });

  let sourceMode: 'github' | 'sandbox-sample' = 'github';

  try {
    await execFileAsync(
      'git',
      ['clone', '--depth', '1', '--branch', targetBranch, authCloneUrl, sandboxPath],
      { timeout: 12000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }
    );
  } catch {
    // Retry without explicit branch (uses repo's default branch)
    try {
      fs.rmSync(sandboxPath, { recursive: true, force: true });
      fs.mkdirSync(sandboxPath, { recursive: true });
      await execFileAsync('git', ['clone', '--depth', '1', authCloneUrl, sandboxPath], {
        timeout: 12000,
        env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
      });
    } catch {
      // Offline / unreachable fallback: populate realistic multi-stack sandbox repo
      sourceMode = 'sandbox-sample';
      fs.rmSync(sandboxPath, { recursive: true, force: true });
      fs.mkdirSync(sandboxPath, { recursive: true });
      createSampleRepoInSandbox(sandboxPath, `${owner}/${repoName}`);
    }
  }

  const fileTree = walkRepoFiles(sandboxPath);
  const { languages, stacks } = detectLanguagesAndStacks(sandboxPath, fileTree);
  const findings = await runAllAnalyzers(sandboxPath, fileTree);
  const sarif = toSarifReport(`${owner}/${repoName}`, targetBranch, findings);

  const session: ScanSession = {
    id,
    repoInput: `${owner}/${repoName}`,
    owner,
    repoName: `${owner}/${repoName}`,
    branch: targetBranch,
    availableBranches: Array.from(new Set([targetBranch, 'main', 'develop'])),
    createdAt: new Date().toISOString(),
    status: 'ready',
    sourceMode,
    sandboxPath,
    languages,
    stacks,
    findings,
    sarif,
    fileTree,
    auditLog: [
      {
        id: uuid(),
        timestamp: new Date().toISOString(),
        action: 'ingest_and_scan',
        detail: `Cloned ${owner}/${repoName} (${targetBranch}) via ${sourceMode} and detected ${findings.length} findings across ${fileTree.length} files.`,
      },
    ],
  };

  sessions.set(id, session);
    const clientId = String(req.headers['x-client-id'] || '');
  if (clientId) sessionOwners.set(id, clientId);
  await saveSessionToDb(session, clientId);
  res.json(session);
});

async function ensureSandbox(session: ScanSession, githubToken = ''): Promise<void> {
  if (fs.existsSync(session.sandboxPath)) return;
  fs.mkdirSync(session.sandboxPath, { recursive: true });
  const tok = githubToken.trim();
  const cloneUrl = tok ? `https://x-access-token:${tok}@github.com/${session.repoName}.git` : `https://github.com/${session.repoName}.git`;
  try {
    await execFileAsync(
      'git',
      ['clone', '--depth', '1', '--branch', session.branch || 'main', cloneUrl, session.sandboxPath],
      { timeout: 12000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }
    );
  } catch {
    createSampleRepoInSandbox(session.sandboxPath, session.repoName);
  }
}

// Rescan / change branch
app.post('/api/sessions/:id/rescan', async (req, res) => {
  const session = sessions.get(req.params.id);
  if (!session) return res.status(404).json({ error: 'Session not found' });

  await ensureSandbox(session);
  const { branch } = req.body as { branch?: string };
  if (branch && branch !== session.branch) {
    session.branch = branch;
    if (!session.availableBranches.includes(branch)) {
      session.availableBranches.push(branch);
    }
  }

  await rescanSessionSandbox(session);
  await saveSessionToDb(session, sessionOwners.get(session.id) || '');
  res.json(session);
});

// Read file in sandbox
app.get('/api/sessions/:id/file', (req, res) => {
  const session = sessions.get(req.params.id);
  if (!session) return res.status(404).json({ error: 'Session not found' });

  const relPath = String(req.query.path || '');
  const resolved = path.resolve(session.sandboxPath, relPath);
  if (!resolved.startsWith(path.resolve(session.sandboxPath))) {
    return res.status(403).json({ error: 'Path traversal blocked' });
  }
  if (!fs.existsSync(resolved)) {
    return res.status(404).json({ error: 'File not found' });
  }
  const content = fs.readFileSync(resolved, 'utf8');
  res.json({ path: relPath, content });
});
const aiHits = new Map<string, { count: number; resetAt: number }>();
function allowAiRequest(ip: string): boolean {
  const now = Date.now();
  const entry = aiHits.get(ip);
  if (!entry || now > entry.resetAt) {
    aiHits.set(ip, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (entry.count >= 15) return false;
  entry.count++;
  return true;
}

// Standalone Fix Agent chat (when no repo session is attached yet)
app.post('/api/agent/chat', async (req, res) => {
  const { prompt, history } = req.body as { prompt?: string; history?: { role: string; content: string }[] };
  const text = (prompt || '').trim();
  const lower = text.toLowerCase();

  const codeKeywords = [
    'code', 'fix', 'bug', 'error', 'security', 'xss', 'sql', 'injection',
    'secret', 'token', 'key', 'dependency', 'dependencies', 'npm', 'pip',
    'docker', 'yaml', 'ci', 'workflow', 'function', 'api', 'auth', 'cors',
    'csrf', 'react', 'typescript', 'python', 'javascript', 'node', 'express',
    'vulnerability', 'sarif', 'repo', 'branch', 'pr', 'git', 'patch', 'refactor',
    'explain', 'review', 'scan', 'audit', 'help', 'hi', 'hello',
  ];

  const offTopic = /\b(weather|recipe|horoscope|cricket|football|joke|song lyrics|movie review)\b/i.test(lower);
  const isCode = !offTopic && (text.length > 0);

  if (!isCode) {
    return res.json({
      reply: {
        id: uuid(),
        role: 'assistant',
        timestamp: new Date().toISOString(),
        content:
          '🛡️ **Code-Only Guardrail:** I can only help with software engineering, security findings, code fixes, and repository reviews. Ask me to review a snippet, explain a vulnerability, or link a scanned repository!',
      },
    });
  }
  if (!isCode) {
    return res.json({
      reply: {
        id: uuid(),
        role: 'assistant',
        timestamp: new Date().toISOString(),
        content:
          '🛡️ **Code-Only Guardrail:** I can only help with software engineering, security findings, code fixes, and repository reviews. Ask me to review a snippet, explain a vulnerability, or link a scanned repository!',
      },
    });
  }

  if (!allowAiRequest(req.ip || 'unknown')) {
    return res.status(429).json({
      reply: {
        id: uuid(),
        role: 'assistant',
        timestamp: new Date().toISOString(),
        content: '⏳ Rate limit reached (15 requests/minute). Please wait a moment and try again.',
      },
    });
  }

  try {
    const aiText = await askGemini(text, '', Array.isArray(history) ? history : []);
    if (aiText) {
      return res.json({
        reply: {
          id: uuid(),
          role: 'assistant',
          timestamp: new Date().toISOString(),
          content: aiText,
        },
      });
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('Gemini error:', msg);
    return res.json({
      reply: {
        id: uuid(),
        role: 'assistant',
        timestamp: new Date().toISOString(),
        content: `⚠️ Gemini API error: ${msg}`,
      },
    });
  }


  let content ='I am ready in **Standalone AI Agent** mode. Paste any code snippet for a security & bug review, or attach a scanned repository from the `+` button below so I can generate verified patches in an isolated sandbox.';

  if (lower.includes('xss') || lower.includes('innerhtml') || lower.includes('dangerouslysetinnerhtml')) {
    content =
      'To fix **Cross-Site Scripting (XSS)**:\n1. Never pass raw user input into `dangerouslySetInnerHTML` or `innerHTML`.\n2. Render text directly in JSX (`{comment}`) or sanitize HTML with `DOMPurify.sanitize(html)` first.\n3. Enforce a strict `Content-Security-Policy` header.';
  } else if (lower.includes('sql') || lower.includes('injection')) {
    content =
      'To prevent **SQL Injection**:\n1. Replace template-literal or string-concatenated SQL (`SELECT ... ${id}`) with parameterized queries (`SELECT ... WHERE id = $1`, `[id]`).\n2. Validate and coerce input types (e.g. Zod) before querying.';
  } else if (lower.includes('secret') || lower.includes('token') || lower.includes('api key')) {
    content =
      'To remediate **Hardcoded Secrets**:\n1. Rotate the exposed key immediately.\n2. Move it to an environment variable (`process.env.SECRET_NAME`) and add `.env` to `.gitignore`.\n3. Use a secret scanner in CI (Gitleaks) to block future commits.';
  }

  return res.json({
    reply: {
      id: uuid(),
      role: 'assistant',
      timestamp: new Date().toISOString(),
      content,
    },
  });
});

// Fix Agent chat endpoint
app.post('/api/sessions/:id/agent/chat', async (req, res) => {
  const session = sessions.get(req.params.id);
  if (!session) return res.status(404).json({ error: 'Session not found' });

  const { prompt, selectedFindingId, autoApproveLowRisk, history, mode, githubToken } = req.body as {
    prompt: string;
    selectedFindingId?: string;
    autoApproveLowRisk?: boolean;
    history?: { role: string; content: string }[];
    mode?: 'chat' | 'fix';
    githubToken?: string;
  };
  await ensureSandbox(session, githubToken || '');

  const reply = await handleAgentPrompt(session, prompt, selectedFindingId, Boolean(autoApproveLowRisk), Array.isArray(history) ? history : [], mode === 'chat' ? 'chat' : 'fix');
  res.json({ reply, session });
});

// Apply approved diff in sandbox + verify with rescan
app.post('/api/sessions/:id/agent/apply', async (req, res) => {
  const session = sessions.get(req.params.id);
  if (!session) return res.status(404).json({ error: 'Session not found' });

  const { file, before, after, findingId, githubToken } = req.body as { file: string; before: string; after: string; findingId?: string; githubToken?: string };
  await ensureSandbox(session, githubToken || '');
  const applyRes = applyPatchInSandbox(session, file, before, after);
  if (!applyRes.ok) {
    return res.status(400).json({ error: applyRes.message });
  }
  if (findingId) {
    session.findings = session.findings.map((f) => (f.id === findingId ? { ...f, fixed: true } : f));
  }
  const rescan = await rescanSessionSandbox(session);
  await saveSessionToDb(session, sessionOwners.get(session.id) || '');
  res.json({ ok: true, message: applyRes.message, rescan, session });
});

// Undo last sandbox change
app.post('/api/sessions/:id/agent/undo', async (req, res) => {
  const session = sessions.get(req.params.id);
  if (!session) return res.status(404).json({ error: 'Session not found' });

  const undoRes = undoLastSandboxChange(session);
  if (undoRes.ok) {
    await rescanSessionSandbox(session);
  }
  await saveSessionToDb(session, sessionOwners.get(session.id) || '');
  res.json({ ...undoRes, session });
});

// Verify GitHub Personal Access Token & return connected user
app.post('/api/github/verify', async (req, res) => {
  const { token } = req.body as { token?: string };
  if (!token || !token.trim()) {
    return res.status(400).json({ ok: false, error: 'GitHub token is required.' });
  }
  try {
    const ghRes = await fetch('https://api.github.com/user', {
      headers: {
        Authorization: `Bearer ${token.trim()}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'SYNTEHOR-Agent',
      },
    });
    const data = (await ghRes.json()) as { id?: number; login?: string; name?: string; avatar_url?: string; message?: string };
    if (!ghRes.ok || !data.login) {
      return res.status(401).json({ ok: false, error: data.message || 'Invalid GitHub token.' });
    }
    await saveUserProfile({
      github_id: String(data.id ?? data.login),
      username: data.login,
      name: data.name || data.login,
      avatar_url: data.avatar_url || '',
    });
    return res.json({

      ok: true,
      login: data.login,
      name: data.name || data.login,
      avatarUrl: data.avatar_url || '',
    });
  } catch (err) {
    return res.status(502).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Could not reach GitHub API.',
    });
  }
});

// Fix all active findings in sandbox & verify with rescan (0 errors)
app.post('/api/sessions/:id/agent/fix-all', async (req, res) => {
  const session = sessions.get(req.params.id);
  if (!session) return res.status(404).json({ error: 'Session not found' });

  await ensureSandbox(session);
  const result = await fixAllFindingsInSandbox(session);
  await saveSessionToDb(session, sessionOwners.get(session.id) || '');
  res.json({ ...result, session });
});

// Commit & Push PR (creates new branch, can push to main if requested)
app.post('/api/sessions/:id/agent/push-pr', async (req, res) => {
  const session = sessions.get(req.params.id);
  if (!session) return res.status(404).json({ error: 'Session not found' });

  const { githubToken, commitMessage, branchName: customBranch } = (req.body || {}) as {
    githubToken?: string;
    commitMessage?: string;
    branchName?: string;
  };

  await ensureSandbox(session, githubToken || '');
  const branchName = (customBranch && customBranch.trim()) || session.branch || 'main';
  let msg = (commitMessage && commitMessage.trim()) || '';
  if (!msg) {
    const recentFixes = session.auditLog.slice(0, 5).map((a) => a.detail).join("; ");
    const aiMsg = await askGemini(
      "Write a single concise conventional commit message (max 70 chars, no quotes, no markdown) summarizing these changes: " + (recentFixes || "security and code fixes")
    ).catch(() => null);
    msg = (aiMsg || 'fix: apply verified security & code fixes via SYNTEHOR').split("\n")[0].replace(/["`]/g, '').slice(0, 72);
  }

  try {
    ensureGitIdentity(session.sandboxPath);
    execSync(`git checkout -B ${branchName}`, { cwd: session.sandboxPath, stdio: 'ignore' });

    try {
      execSync(`git add -A && git commit -m "${msg.replace(/"/g, '\\"')}"`, {
        cwd: session.sandboxPath,
        stdio: 'ignore',
      });
    } catch {
      // already committed or nothing to commit
    }
  } catch {
    // ignore if sandbox git unavailable
  }

  const token = (githubToken || '').trim();
  let pushed = false;
  const prCreated = false;
  const prUrl = '';
  let pushNote = 'Prepared branch locally. Provide a GitHub token to push directly.';

  // Simplified push: directly push to target branch (e.g., main) without creating a PR
  if (token && session.sourceMode === 'github') {
    const authedRemote = `https://x-access-token:${token}@github.com/${session.repoName}.git`;
    try {
      execSync(`git push -u "${authedRemote}" "HEAD:${branchName}"`, {
        cwd: session.sandboxPath,
        stdio: 'pipe',
      });
      pushed = true;
      pushNote = `✅ Pushed changes to \`${branchName}\` on GitHub: https://github.com/${session.repoName}/tree/${branchName}`;
    } catch {
      const fallbackBranch = `syntheor/fix-${session.id.slice(0, 6)}`;
      try {
        execSync(`git push -u "${authedRemote}" "HEAD:${fallbackBranch}"`, {
          cwd: session.sandboxPath,
          stdio: 'pipe',
        });
        pushed = true;
        pushNote = `✅ Pushed fix branch \`${fallbackBranch}\` to GitHub: https://github.com/${session.repoName}/tree/${fallbackBranch}`;
      } catch (err2) {
        const raw = err2 instanceof Error ? err2.message : 'Git push failed';
        const safeMsg = token ? raw.split(token).join('***') : raw;
        pushNote = `Could not push to ${session.repoName} (${safeMsg.slice(0, 140)}). Ensure your GitHub account has write access to this repo.`;
      }
    }
  } else if (!token) {
    pushNote = 'Sign in with GitHub first so SYNTHEOR has permission to push to your repository.';
  } else {
    pushNote = 'Cannot push: this session used the offline sample repo instead of a live GitHub clone.';
  }

  session.auditLog.unshift({
    id: uuid(),
    timestamp: new Date().toISOString(),
    action: 'create_pull_request',
    detail: `${prCreated ? 'Opened PR' : pushed ? 'Pushed branch' : 'Prepared PR'} ${branchName} -> ${session.branch}.`,
  });

  res.json({
    ok: true,
    pushed,
    prCreated,
    needsGithubToken: !token,
    branch: branchName,
    base: session.branch,
    prUrl,
        message: pushNote,
    session,
  });
});

app.get('/api/auth/github', (req, res) => {
  const clientId = process.env.GITHUB_CLIENT_ID;
  if (!clientId) {
    return res.status(500).send('GITHUB_CLIENT_ID is not configured.');
  }
  const redirectUri = `${req.protocol}://${req.get('host')}/api/auth/github/callback`;
  const url = new URL('https://github.com/login/oauth/authorize');
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('scope', 'repo');
  res.redirect(url.toString());
});

app.get('/api/auth/github/callback', async (req, res) => {
  const code = String(req.query.code || '');
  const clientId = process.env.GITHUB_CLIENT_ID;
  const clientSecret = process.env.GITHUB_CLIENT_SECRET;
  if (!code || !clientId || !clientSecret) {
    return res.redirect('/#github_error=missing_code');
  }

  try {
    const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        client_id: clientId,
        client_secret: clientSecret,
        code,
      }),
    });
    const data = (await tokenRes.json()) as { access_token?: string };
    if (!data.access_token) {
      return res.redirect('/#github_error=oauth_failed');
    }

    const ghUserRes = await fetch('https://api.github.com/user', {
      headers: {
        Authorization: `Bearer ${data.access_token}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'SYNTEHOR-Agent',
      },
    });
    if (ghUserRes.ok) {
      const ghUser = (await ghUserRes.json()) as {
        id?: number;
        login?: string;
        name?: string;
        avatar_url?: string;
      };
      if (ghUser.login) {
        await saveUserProfile({
          github_id: String(ghUser.id ?? ghUser.login),
          username: ghUser.login,
          name: ghUser.name || ghUser.login,
          avatar_url: ghUser.avatar_url || '',
        });
      }
    }

    return res.redirect(`/#github_token=${encodeURIComponent(data.access_token)}`);
  } catch {
    return res.redirect('/#github_error=oauth_failed');
  }
});

app.get('/api/chats', async (req, res) => {
  const clientId = String(req.headers['x-client-id'] || '');
  if (!clientId) return res.json([]);
  const chats = await loadChatsFromDb(clientId);
  res.json(chats);
});

app.post('/api/chats', async (req, res) => {
  const clientId = String(req.headers['x-client-id'] || '');
  const chat = req.body;
  if (clientId && chat?.id) {
    await saveChatToDb(chat, clientId);
  }
  res.json({ ok: true });
});

app.delete('/api/chats/:id', async (req, res) => {
  await deleteChatFromDb(req.params.id);
  res.json({ ok: true });
});


app.get('/api/ai-check', async (_req, res) => {
  res.json(await testAi());
});

app.get('/api/db-check', async (_req, res) => {
  res.json(await testDb());
});

const clientDistPath = path.resolve(process.cwd(), 'dist');
if (fs.existsSync(clientDistPath)) {
  app.use(express.static(clientDistPath));
  app.get('*', (_req, res) => {
    res.sendFile(path.join(clientDistPath, 'index.html'));
  });
}

const PORT = Number(process.env.PORT) || 3001;
app.listen(PORT, () => {
  console.log(`StackShield API running on http://localhost:${PORT}`);
});
