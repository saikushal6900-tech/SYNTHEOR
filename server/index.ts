import 'dotenv/config';
import { askGemini, testAi } from './gemini.js';
import { runAutonomousAgentLoop } from './agentLoop.js';
import { streamChatTokens, SYSTEM_PROMPTS } from './llmRouter.js';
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
import { fetchRepoFilesViaApi, createBranchCommitAndPr } from './githubApi.js';
import express from 'express';
import cors from 'cors';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { v4 as uuid } from 'uuid';
import type { ScanSession } from '../src/types/index.js';
import { walkRepoFiles, detectLanguagesAndStacks } from './stackDetector.js';
import { runAllAnalyzers, toSarifReport } from './analyzers.js';
import {
  applyPatchInSandbox,
  fixAllFindingsInSandbox,
  handleAgentPrompt,
  rescanSessionSandbox,
  undoLastSandboxChange,
} from './fixAgent.js';

const app = express();
app.set('trust proxy', 1);

const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || '[https://syntheor.onrender.com](https://syntheor.onrender.com),http://localhost:5173,http://localhost:3001')
  .split(',')
  .map((o) => o.trim());

app.use(
  cors({
    origin: (origin, cb) => {
      if (!origin || ALLOWED_ORIGINS.includes(origin)) return cb(null, true);
      return cb(new Error('CORS origin blocked'));
    },
    credentials: true,
  })
);
app.use(express.json({ limit: '2mb' }));

const CANONICAL_HOST = process.env.CANONICAL_HOST?.trim();
if (CANONICAL_HOST) {
  app.use((req, res, next) => {
    if (req.hostname && req.hostname !== CANONICAL_HOST && req.hostname !== 'localhost') {
      return res.redirect(301, `https://${CANONICAL_HOST}${req.originalUrl}`);
    }
    next();
  });
}

const SANDBOX_ROOT = path.join(os.tmpdir(), 'stackshield-sandboxes');
fs.mkdirSync(SANDBOX_ROOT, { recursive: true });

const sessions = new Map<string, ScanSession>();
const sessionOwners = new Map<string, string>();

function parseCookie(header: string | undefined, name: string): string {
  if (!header) return '';
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return '';
}

function getAuthToken(req: express.Request): string {
  return parseCookie(req.headers.cookie, 'syntheor_gh') || String((req.body as { githubToken?: string })?.githubToken || '').trim();
}

function parseGithubRepoStrict(raw: string): { owner: string; repoName: string } {
  const cleaned = raw.trim().replace(/\.git$/, '').replace(/\/$/, '');
  const shorthand = /^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/;
  const mShort = cleaned.match(shorthand);
  if (mShort) return { owner: mShort[1], repoName: mShort[2] };

  let parsed: URL;
  try {
    parsed = new URL(cleaned);
  } catch {
    throw new Error('Invalid repository URL. Use [https://github.com/owner/repo](https://github.com/owner/repo) or owner/repo.');
  }
  if (parsed.protocol !== 'https:' || parsed.hostname.toLowerCase() !== 'github.com') {
    throw new Error('Only [https://github.com](https://github.com) repositories are allowed.');
  }
  const parts = parsed.pathname.split('/').filter(Boolean);
  if (parts.length < 2 || !/^[A-Za-z0-9_.-]+$/.test(parts[0]) || !/^[A-Za-z0-9_.-]+$/.test(parts[1])) {
    throw new Error('Invalid GitHub repository path.');
  }
  return { owner: parts[0], repoName: parts[1] };
}

const rateBuckets = new Map<string, { count: number; resetAt: number }>();
function rateLimit(key: string, maxPerMin: number): boolean {
  const now = Date.now();
  const entry = rateBuckets.get(key);
  if (!entry || now > entry.resetAt) {
    rateBuckets.set(key, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (entry.count >= maxPerMin) return false;
  entry.count++;
  return true;
}

async function ensureSandboxFromApi(session: ScanSession, token?: string): Promise<void> {
  if (fs.existsSync(session.sandboxPath) && fs.readdirSync(session.sandboxPath).length > 0) return;
  fs.mkdirSync(session.sandboxPath, { recursive: true });
  const { files } = await fetchRepoFilesViaApi(session.owner, session.repoName.split('/')[1], session.branch || 'main', token);
  for (const f of files) {
    const abs = path.join(session.sandboxPath, f.path);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, f.content, 'utf8');
  }
}

app.get('/api/health', (_req, res) => res.json({ ok: true, uptime: process.uptime() }));
app.get('/api/ai-check', async (_req, res) => res.json(await testAi()));
app.get('/api/db-check', async (_req, res) => res.json(await testDb()));

app.get('/api/auth/me', async (req, res) => {
  const token = getAuthToken(req);
  if (!token) return res.json({ authenticated: false });
  try {
    const ghRes = await fetch('[https://api.github.com/user](https://api.github.com/user)', {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'SYNTEHOR-Agent' },
    });
    if (!ghRes.ok) return res.json({ authenticated: false });
    const u = (await ghRes.json()) as { login?: string; name?: string; avatar_url?: string };
    return res.json({ authenticated: Boolean(u.login), login: u.login, name: u.name || u.login, avatarUrl: u.avatar_url || '' });
  } catch {
    return res.json({ authenticated: false });
  }
});

app.get('/api/github/repos', async (req, res) => {
  const token = getAuthToken(req);
  if (!token) return res.status(401).json({ error: 'Not authenticated' });
  try {
    const ghRes = await fetch(
      '[https://api.github.com/user/repos?sort=updated&per_page=100&affiliation=owner,collaborator,organization_member](https://api.github.com/user/repos?sort=updated&per_page=100&affiliation=owner,collaborator,organization_member)',
      { headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'SYNTEHOR-Agent' } }
    );
    if (!ghRes.ok) return res.status(ghRes.status).json([]);
    return res.json(await ghRes.json());
  } catch {
    return res.status(502).json([]);
  }
});

app.post('/api/github/verify', async (req, res) => {
  const { token } = req.body as { token?: string };
  if (!token?.trim()) return res.status(400).json({ ok: false, error: 'GitHub token is required.' });
  try {
    const ghRes = await fetch('[https://api.github.com/user](https://api.github.com/user)', {
      headers: { Authorization: `Bearer ${token.trim()}`, Accept: 'application/vnd.github+json', 'User-Agent': 'SYNTEHOR-Agent' },
    });
    const data = (await ghRes.json()) as { id?: number; login?: string; name?: string; avatar_url?: string; message?: string };
    if (!ghRes.ok || !data.login) return res.status(401).json({ ok: false, error: data.message || 'Invalid GitHub token.' });
    await saveUserProfile({
      github_id: String(data.id ?? data.login),
      username: data.login,
      name: data.name || data.login,
      avatar_url: data.avatar_url || '',
    });
    return res.json({ ok: true, login: data.login, name: data.name || data.login, avatarUrl: data.avatar_url || '' });
  } catch (err) {
    return res.status(502).json({ ok: false, error: err instanceof Error ? err.message : 'Could not reach GitHub API.' });
  }
});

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

app.delete('/api/sessions/:id', async (req, res) => {
  const existed = sessions.delete(req.params.id);
  await deleteSessionFromDb(req.params.id);
  if (!existed) return res.status(404).json({ error: 'Session not found' });
  res.json({ ok: true });
});

app.post('/api/scan', async (req, res) => {
  if (!rateLimit(`scan:${req.ip}`, 10)) {
    return res.status(429).json({ error: 'Too many scan requests. Please wait a minute.' });
  }
  const { repoInput, branch } = req.body as { repoInput?: string; branch?: string };
  if (!repoInput?.trim()) return res.status(400).json({ error: 'Repository URL is required.' });

  let owner: string;
  let repoName: string;
  try {
    ({ owner, repoName } = parseGithubRepoStrict(repoInput));
  } catch (err) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid repo URL' });
  }

  const token = getAuthToken(req);
  const targetBranch = (branch || 'main').trim();
  const id = uuid();
  const sandboxPath = path.join(SANDBOX_ROOT, id);
  fs.mkdirSync(sandboxPath, { recursive: true });

  try {
    const { files, rateLimited } = await fetchRepoFilesViaApi(owner, repoName, targetBranch, token);
    if (rateLimited) {
      return res.status(429).json({ error: 'GitHub API rate limit reached. Sign in with GitHub to increase your limit.' });
    }
    for (const f of files) {
      const abs = path.join(sandboxPath, f.path);
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, f.content, 'utf8');
    }
  } catch (err) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to fetch repository' });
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
    sourceMode: 'github',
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
        detail: `Fetched ${owner}/${repoName} (${targetBranch}) via GitHub API and found ${findings.length} issues across ${fileTree.length} files.`,
      },
    ],
  };

  sessions.set(id, session);
  const clientId = String(req.headers['x-client-id'] || '');
  if (clientId) sessionOwners.set(id, clientId);
  await saveSessionToDb(session, clientId);
  res.json(session);
});

app.post('/api/sessions/:id/rescan', async (req, res) => {
  const session = sessions.get(req.params.id);
  if (!session) return res.status(404).json({ error: 'Session not found' });
  await ensureSandboxFromApi(session, getAuthToken(req));
  const { branch } = req.body as { branch?: string };
  if (branch && branch !== session.branch) {
    session.branch = branch;
    if (!session.availableBranches.includes(branch)) session.availableBranches.push(branch);
  }
  await rescanSessionSandbox(session);
  await saveSessionToDb(session, sessionOwners.get(session.id) || '');
  res.json(session);
});

app.get('/api/sessions/:id/file', async (req, res) => {
  const session = sessions.get(req.params.id);
  if (!session) return res.status(404).json({ error: 'Session not found' });
  await ensureSandboxFromApi(session, getAuthToken(req));
  const relPath = String(req.query.path || '');
  const resolved = path.resolve(session.sandboxPath, relPath);
  if (!resolved.startsWith(path.resolve(session.sandboxPath))) {
    return res.status(403).json({ error: 'Path traversal blocked' });
  }
  if (!fs.existsSync(resolved)) return res.status(404).json({ error: 'File not found' });
  res.json({ path: relPath, content: fs.readFileSync(resolved, 'utf8') });
});

app.post('/api/agent/stream', async (req, res) => {
  const { prompt, preferredProvider } = req.body as { prompt?: string; preferredProvider?: 'gemini' | 'groq' | 'openrouter' };
  if (!prompt?.trim()) return res.status(400).json({ error: 'Prompt required' });
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  try {
    await streamChatTokens({
      system: SYSTEM_PROMPTS.chat,
      prompt: prompt.trim(),
      preferredProvider,
      onToken: (token) => res.write(`data: ${JSON.stringify({ token })}\n\n`),
    });
    res.write('data: {"done":true}\n\n');
  } catch (err) {
    res.write(`data: ${JSON.stringify({ error: err instanceof Error ? err.message : 'Stream failed' })}\n\n`);
  } finally {
    res.end();
  }
});

app.post('/api/agent/chat', async (req, res) => {
  if (!rateLimit(`ai:${req.ip}`, 15)) {
    return res.status(429).json({ error: 'Rate limit reached (15 requests/minute).' });
  }
  const { prompt, history } = req.body as { prompt?: string; history?: { role: string; content: string }[] };
  const text = (prompt || '').trim();
  if (!text) return res.status(400).json({ error: 'Prompt is required.' });

  const replyText = await askGemini(text, '', Array.isArray(history) ? history : []);
  if (!replyText) {
    return res.status(503).json({ error: 'AI service temporarily unavailable. Please try again.' });
  }
  res.json({
    reply: { id: uuid(), role: 'assistant', timestamp: new Date().toISOString(), content: replyText },
  });
});

app.post('/api/sessions/:id/agent/chat', async (req, res) => {
  if (!rateLimit(`ai:${req.ip}`, 15)) {
    return res.status(429).json({ error: 'Rate limit reached (15 requests/minute).' });
  }
  const session = sessions.get(req.params.id);
  if (!session) return res.status(404).json({ error: 'Session not found' });
  await ensureSandboxFromApi(session, getAuthToken(req));

  const { prompt, selectedFindingId, autoApproveLowRisk, history, mode, preferredProvider } = req.body as {
    prompt: string;
    selectedFindingId?: string;
    autoApproveLowRisk?: boolean;
    history?: { role: string; content: string }[];
    mode?: 'chat' | 'fix';
    preferredProvider?: 'gemini' | 'groq' | 'openrouter';
  };
  if (prompt.trim() === '/test') {
    const { executeReadOnlyTool } = await import('./agentTools.js');
    const out = executeReadOnlyTool(session, 'run_checks', {});
    return res.json({ reply: { id: uuid(), role: 'assistant', timestamp: new Date().toISOString(), content: out }, session });
  }
  if (mode !== 'chat' && !prompt.toLowerCase().includes('undo') && !prompt.toLowerCase().includes('fix all') && !prompt.toLowerCase().includes('push')) {
    try {
      const loopReply = await runAutonomousAgentLoop({
        session, prompt, history: Array.isArray(history) ? history : [], selectedFindingId, preferredProvider,
      });
      return res.json({ reply: loopReply, session });
    } catch {}
  }
  const reply = await handleAgentPrompt(
    session,
    prompt,
    selectedFindingId,
    Boolean(autoApproveLowRisk),
    Array.isArray(history) ? history : [],
    mode === 'chat' ? 'chat' : 'fix'
  );
  res.json({ reply, session });
});

app.post('/api/sessions/:id/agent/apply', async (req, res) => {
  const session = sessions.get(req.params.id);
  if (!session) return res.status(404).json({ error: 'Session not found' });
  const { file, before, after, findingId } = req.body as {
    file: string;
    before: string;
    after: string;
    findingId?: string;
  };
  await ensureSandboxFromApi(session, getAuthToken(req));
  const applyRes = applyPatchInSandbox(session, file, before, after);
  if (!applyRes.ok) return res.status(400).json({ error: applyRes.message });
  if (findingId) {
    session.findings = session.findings.map((f) => (f.id === findingId ? { ...f, fixed: true } : f));
  }
  const rescan = await rescanSessionSandbox(session);
  await saveSessionToDb(session, sessionOwners.get(session.id) || '');
  res.json({ ok: true, message: applyRes.message, rescan, session });
});

app.post('/api/sessions/:id/agent/undo', async (req, res) => {
  const session = sessions.get(req.params.id);
  if (!session) return res.status(404).json({ error: 'Session not found' });
  const undoRes = undoLastSandboxChange(session);
  if (undoRes.ok) await rescanSessionSandbox(session);
  await saveSessionToDb(session, sessionOwners.get(session.id) || '');
  res.json({ ...undoRes, session });
});

app.post('/api/sessions/:id/agent/fix-all', async (req, res) => {
  const session = sessions.get(req.params.id);
  if (!session) return res.status(404).json({ error: 'Session not found' });
  await ensureSandboxFromApi(session, getAuthToken(req));
  const result = await fixAllFindingsInSandbox(session);
  await saveSessionToDb(session, sessionOwners.get(session.id) || '');
  res.json({ ...result, session });
});

app.post('/api/sessions/:id/agent/push-pr', async (req, res) => {
  const session = sessions.get(req.params.id);
  if (!session) return res.status(404).json({ error: 'Session not found' });

  const token = getAuthToken(req);
  if (!token) {
    return res.status(401).json({ error: 'Sign in with GitHub to create a fix branch and Pull Request.' });
  }
  await ensureSandboxFromApi(session, token);

  const editedFiles = Array.from(
    new Set(session.auditLog.filter((a) => a.action === 'edit_file' && a.file).map((a) => a.file!))
  );
  if (editedFiles.length === 0) {
    return res.status(400).json({ error: 'No applied sandbox patches found. Apply a fix first.' });
  }

  const changes = editedFiles
    .filter((f) => fs.existsSync(path.join(session.sandboxPath, f)))
    .map((f) => ({ path: f, content: fs.readFileSync(path.join(session.sandboxPath, f), 'utf8') }));

  const [owner, repo] = session.repoName.split('/');
  try {
    const { branch, prUrl } = await createBranchCommitAndPr({
      owner,
      repo,
      baseBranch: session.branch || 'main',
      token,
      changes,
      commitMessage: 'fix: apply verified security & code fixes via SYNTEHOR',
      prTitle: 'fix: SYNTEHOR automated security & code review fixes',
      prBody: `Applied ${changes.length} verified patch(es) via SYNTEHOR.\n\nFiles updated:\n${changes.map((c) => `- \`${c.path}\``).join('\n')}`,
    });

    session.auditLog.unshift({
      id: uuid(),
      timestamp: new Date().toISOString(),
      action: 'create_pull_request',
      detail: `Opened PR on ${branch} -> ${session.branch}: ${prUrl}`,
    });
    await saveSessionToDb(session, sessionOwners.get(session.id) || '');

    return res.json({
      ok: true,
      pushed: true,
      prCreated: true,
      branch,
      base: session.branch,
      prUrl,
      message: `✅ Opened Pull Request on \`${branch}\`: ${prUrl}`,
      session,
    });
  } catch (err) {
    return res.status(502).json({ error: err instanceof Error ? err.message : 'GitHub PR creation failed' });
  }
});

app.get('/api/auth/github', (req, res) => {
  const clientId = process.env.GITHUB_CLIENT_ID;
  if (!clientId) return res.status(500).send('GITHUB_CLIENT_ID is not configured.');
  const redirectUri = `${req.protocol}://${req.get('host')}/api/auth/github/callback`;
  const url = new URL('[https://github.com/login/oauth/authorize](https://github.com/login/oauth/authorize)');
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('scope', 'repo');
  res.redirect(url.toString());
});

app.get('/api/auth/github/callback', async (req, res) => {
  const code = String(req.query.code || '');
  const clientId = process.env.GITHUB_CLIENT_ID;
  const clientSecret = process.env.GITHUB_CLIENT_SECRET;
  if (!code || !clientId || !clientSecret) return res.redirect('/#github_error=missing_code');

  try {
    const tokenRes = await fetch('[https://github.com/login/oauth/access_token](https://github.com/login/oauth/access_token)', {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ client_id: clientId, client_secret: clientSecret, code }),
    });
    const data = (await tokenRes.json()) as { access_token?: string };
    if (!data.access_token) return res.redirect('/#github_error=oauth_failed');

    const ghUserRes = await fetch('[https://api.github.com/user](https://api.github.com/user)', {
      headers: { Authorization: `Bearer ${data.access_token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'SYNTEHOR-Agent' },
    });
    if (ghUserRes.ok) {
      const ghUser = (await ghUserRes.json()) as { id?: number; login?: string; name?: string; avatar_url?: string };
      if (ghUser.login) {
        await saveUserProfile({
          github_id: String(ghUser.id ?? ghUser.login),
          username: ghUser.login,
          name: ghUser.name || ghUser.login,
          avatar_url: ghUser.avatar_url || '',
        });
      }
    }

    res.cookie('syntheor_gh', data.access_token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });
    return res.redirect('/');
  } catch {
    return res.redirect('/#github_error=oauth_failed');
  }
});

app.post('/api/auth/logout', (_req, res) => {
  res.clearCookie('syntheor_gh');
  res.json({ ok: true });
});

app.get('/api/chats', async (req, res) => {
  const clientId = String(req.headers['x-client-id'] || '');
  if (!clientId) return res.json([]);
  res.json(await loadChatsFromDb(clientId));
});

app.post('/api/chats', async (req, res) => {
  const clientId = String(req.headers['x-client-id'] || '');
  const chat = req.body;
  if (clientId && chat?.id) await saveChatToDb(chat, clientId);
  res.json({ ok: true });
});

app.delete('/api/chats/:id', async (req, res) => {
  await deleteChatFromDb(req.params.id);
  res.json({ ok: true });
});

const clientDistPath = path.resolve(process.cwd(), 'dist');
if (fs.existsSync(clientDistPath)) {
  app.use(express.static(clientDistPath));
  app.get('*', (_req, res) => res.sendFile(path.join(clientDistPath, 'index.html')));
}

const PORT = Number(process.env.PORT) || 3001;
app.listen(PORT, () => console.log(`SYNTEHOR API running on http://localhost:${PORT}`));
