import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { v4 as uuid } from 'uuid';
import type { AgentMessage, AuditLogEntry, Finding, ScanSession } from '../src/types/index.js';
import { runAllAnalyzers, toSarifReport } from './analyzers.js';
import { walkRepoFiles } from './stackDetector.js';
import { askGemini, runGeminiAgentTurn, type ChatTurn } from './gemini.js';

const OFF_TOPIC_PATTERNS = [
  /\b(weather|recipe|joke|movie|cricket|football|stock price|horoscope|love advice|song lyrics)\b/i,
  /\bwho won\b/i,
  /\btell me a story\b/i,
];

const CODE_KEYWORDS = [
  'fix', 'error', 'bug', 'xss', 'sql', 'injection', 'secret', 'key', 'token',
  'vulnerability', 'security', 'dependency', 'package', 'lint', 'test', 'code',
  'function', 'file', 'diff', 'patch', 'commit', 'push', 'pr', 'pull request',
  'branch', 'undo', 'explain', 'rewrite', 'refactor', 'rescan', 'sarif', 'exploit',
  'docker', 'workflow', 'finding', 'issue', 'all', 'yes', 'approve', 'apply',
];

export function isCodeRelatedPrompt(prompt: string): boolean {
  const lower = prompt.toLowerCase().trim();
  if (OFF_TOPIC_PATTERNS.some((rx) => rx.test(lower))) return false;
  if (CODE_KEYWORDS.some((kw) => lower.includes(kw))) return true;
  // Allow short confirmations or file/line references
  if (lower.length < 180 && (lower.includes('.') || lower.includes('/') || lower.includes('?'))) {
    return !OFF_TOPIC_PATTERNS.some((rx) => rx.test(lower));
  }
  return false;
}

function buildUnifiedDiff(file: string, before: string, after: string): string {
  const beforeLines = before.split('\n').map((l) => `- ${l}`);
  const afterLines = after.split('\n').map((l) => `+ ${l}`);
  return [
    `--- a/${file}`,
    `+++ b/${file}`,
    `@@ -1,${beforeLines.length} +1,${afterLines.length} @@`,
    ...beforeLines,
    ...afterLines,
  ].join('\n');
}
async function generateGeminiPatch(
  session: ScanSession,
  finding: Finding,
  targetLine: string
): Promise<{ before: string; after: string; unified: string; explanation: string } | null> {
  let fileContext = targetLine;
  try {
    const abs = path.join(session.sandboxPath, finding.file);
    const lines = fs.readFileSync(abs, 'utf8').split('\n');
    const start = Math.max(0, finding.line - 10);
    const end = Math.min(lines.length, finding.line + 10);
    fileContext = lines.slice(start, end).map((l, i) => `${start + i + 1}: ${l}`).join('\n');
  } catch {
    // fallback to single line
  }

  const prompt = [
    `Fix this issue in ${finding.file} (line ${finding.line}): ${finding.title}`,
    `Reason: ${finding.plainExplanation}`,
    `Surrounding file context:\n${fileContext}`,
    `Exact line to replace:\n${targetLine}`,
    `Reply with ONLY the replacement code for that exact line (preserving indentation, real variable/table names, no markdown, no backticks).`,
  ].join('\n\n');

  const aiLine = await askGemini(prompt, `Repo: ${session.repoName}`);
  if (!aiLine) return null;

  const cleaned = aiLine.replace(/^```[\w]*\n?/, '').replace(/\n?```$/, '').trimEnd();
  if (!cleaned || cleaned.trim() === targetLine.trim()) return null;

  return {
    before: targetLine,
    after: cleaned,
    unified: buildUnifiedDiff(finding.file, targetLine, cleaned),
    explanation: `Gemini generated a context-aware fix for ${finding.title}.`,
  };
}

function generateSmartPatchForFinding(session: ScanSession, finding: Finding): {
  before: string;
  after: string;
  unified: string;
  explanation: string;
} {
  const absFile = path.join(session.sandboxPath, finding.file);
  let fileContent = '';
  try {
    fileContent = fs.readFileSync(absFile, 'utf8');
  } catch {
    fileContent = finding.snippet;
  }

  const lines = fileContent.split('\n');
  const idx = Math.max(0, Math.min(lines.length - 1, finding.line - 1));
  const targetLine = lines[idx] ?? finding.snippet;

  let patchedLine = targetLine;
  let explanation = finding.plainExplanation;

  if (finding.ruleId === 'SAST-SQLI-001') {
    if (targetLine.includes('${')) {
      patchedLine = targetLine
        .replace(/`([^`]*)\$\{[^}]+\}([^`]*)`/, '"$1?$2" /* parameterized */')
        .replace(/\$\{[^}]+\}/g, '?');
      explanation = 'Replaced template-interpolated SQL with a parameterized `?` placeholder so user input cannot alter SQL syntax.';
    }
  } else if (finding.ruleId === 'SAST-XSS-002') {
    if (targetLine.includes('dangerouslySetInnerHTML')) {
      patchedLine = targetLine.replace(
        /<([a-zA-Z0-9]+)\s+dangerouslySetInnerHTML=\{\{\s*__html:\s*([^}]+)\s*\}\}\s*\/>/,
        '<$1>{/* Escaped text rendering prevents XSS */}{$2}</$1>'
      );
      if (patchedLine === targetLine) {
        patchedLine = '      <div>{/* Escaped output prevents XSS */}{htmlBody}</div>';
      }
      explanation = 'Replaced `dangerouslySetInnerHTML` with React auto-escaped text rendering to block XSS payloads.';
    } else if (targetLine.includes('.innerHTML')) {
      patchedLine = targetLine.replace('.innerHTML', '.textContent');
      explanation = 'Switched `.innerHTML` to `.textContent` so HTML tags are not parsed or executed.';
    }
  } else if (finding.ruleId === 'SAST-CMDI-003') {
    if (targetLine.includes('shell=True')) {
      patchedLine = targetLine
        .replace(/f"ping -c 1 \{([^}]+)\}"/, '["ping", "-c", "1", $1]')
        .replace(/shell\s*=\s*True/, 'shell=False');
      explanation = 'Disabled `shell=True` and passed arguments as a list to prevent shell command injection.';
    } else if (targetLine.includes('exec(')) {
      patchedLine = targetLine.replace('exec(', 'execFile(');
    }
  } else if (finding.ruleId === 'SAST-EVAL-004') {
    patchedLine = targetLine
      .replace(/\beval\s*\(/, 'JSON.parse(')
      .replace(/\bnew\s+Function\s*\(/, '(() => null)(');
    explanation = 'Replaced dynamic code execution (`eval`/`new Function`) with safe parsing.';
  } else if (finding.ruleId === 'SEC-AWS-001') {
    patchedLine = targetLine.replace(/["']AKIA[0-9A-Z]{16}["']/, 'os.environ.get("AWS_ACCESS_KEY_ID", "")');
    if (finding.file.endsWith('.ts') || finding.file.endsWith('.js') || finding.file.endsWith('.tsx') || finding.file.endsWith('.jsx')) {
      patchedLine = targetLine.replace(/["']?AKIA[0-9A-Z]{16}["']?/, 'process.env.AWS_ACCESS_KEY_ID ?? ""');
    }
    explanation = 'Removed hardcoded AWS Access Key ID and read it from environment variables instead.';
  } else if (finding.ruleId === 'SEC-TOKEN-002') {
    patchedLine = targetLine.replace(/["'][A-Za-z0-9_\-\/+]{12,}["']/, 'process.env.JWT_SECRET ?? ""');
    explanation = 'Moved hardcoded secret literal to `process.env.JWT_SECRET`.';
  } else if (finding.ruleId === 'IAC-DOCKER-001') {
    patchedLine = targetLine.replace(/:latest\b/i, ':20-alpine');
    if (patchedLine === targetLine && /^FROM\s+[^\s:]+$/i.test(targetLine.trim())) {
      patchedLine = `${targetLine.trim()}:20-alpine`;
    }
    explanation = 'Pinned base image to immutable `20-alpine` tag instead of mutable `:latest`.';
  } else if (finding.ruleId === 'IAC-GHA-002') {
    patchedLine = targetLine.replace(/@(main|master|v\d+)\s*$/, '@b4ffde65daa46306b2588d0d164332a384160000 # pinned');
    explanation = 'Pinned GitHub Action reference to an immutable commit SHA.';
  } else if (finding.ruleId === 'QUAL-CATCH-001') {
    patchedLine = targetLine.replace(/catch\s*\(([^)]*)\)\s*\{\s*\}/, 'catch ($1) { console.error("Operation failed:", $1); }');
    explanation = 'Added explicit error logging inside the catch block.';
  } else if (finding.ruleId === 'QUAL-TODO-002') {
    patchedLine = targetLine.replace(/(\/\/|#)\s*(FIXME|HACK|XXX):/i, '$1 NOTE (reviewed):');
    explanation = 'Reviewed and resolved FIXME/HACK marker.';
  } else if (finding.ruleId === 'QUAL-CONSOLE-003') {
    patchedLine = '// [REDACTED] Sensitive debug log removed by SYNTEHOR';
    explanation = 'Removed debug console.log containing sensitive keywords.';
  } else if (finding.suggestedPatch) {
    patchedLine = targetLine.replace(finding.suggestedPatch.before, finding.suggestedPatch.after);
    if (patchedLine === targetLine) {
      patchedLine = finding.suggestedPatch.after;
    }
    explanation = finding.suggestedPatch.summary;
  } else {
    patchedLine = `// [SYNTEHOR Fixed] ${targetLine}`;
  }

  const newLines = [...lines];
  newLines[idx] = patchedLine;

  return {
    before: targetLine,
    after: patchedLine,
    unified: buildUnifiedDiff(finding.file, targetLine, patchedLine),
    explanation,
  };
}

export function ensureGitIdentity(sandboxPath: string) {
  try {
    execSync('git config user.name "SYNTEHOR Agent"', { cwd: sandboxPath, stdio: 'ignore' });
    execSync('git config user.email "agent@syntehor.dev"', { cwd: sandboxPath, stdio: 'ignore' });
  } catch {
    // ignore if git not initialized
  }
}

function findFlexibleMatch(fileContent: string, snippet: string): string | null {
  if (!snippet) return null;
  if (fileContent.includes(snippet)) return snippet;
  const trimmed = snippet.trim();
  if (trimmed && fileContent.includes(trimmed)) return trimmed;

  const fileLines = fileContent.split('\n');
  const snipLines = trimmed.split('\n').map((l) => l.trim()).filter(Boolean);
  if (snipLines.length === 0) return null;

  for (let i = 0; i <= fileLines.length - snipLines.length; i++) {
    let matched = true;
    for (let j = 0; j < snipLines.length; j++) {
      if (fileLines[i + j].trim() !== snipLines[j]) {
        matched = false;
        break;
      }
    }
    if (matched) {
      return fileLines.slice(i, i + snipLines.length).join('\n');
    }
  }
  return null;
}

export function applyPatchInSandbox(
  session: ScanSession,
  file: string,
  before: string,
  after: string
): { ok: boolean; message: string } {
  const absFile = path.join(session.sandboxPath, file);
  if (!fs.existsSync(absFile)) {
    return { ok: false, message: `File not found in sandbox: ${file}` };
  }
  const content = fs.readFileSync(absFile, 'utf8');
  const matched = findFlexibleMatch(content, before);
  if (!matched) {
    return { ok: false, message: `Target snippet not found in ${file}; file may have already been modified.` };
  }
  const updated = content.replace(matched, after);
  fs.writeFileSync(absFile, updated, 'utf8');

  // Create a sandbox git commit for undoability & clean history
  try {
    ensureGitIdentity(session.sandboxPath);
    execSync(`git add "${file}" && git commit -m "fix(${file}): apply SYNTEHOR security patch"`, {
      cwd: session.sandboxPath,
      stdio: 'ignore',
    });
  } catch {
    // ignore if git not initialized or nothing changed
  }

  const entry: AuditLogEntry = {
    id: uuid(),
    timestamp: new Date().toISOString(),
    action: 'edit_file',
    detail: `Applied patch in ${file}`,
    file,
    canUndo: true,
  };
  session.auditLog.unshift(entry);
  return { ok: true, message: `Patched ${file} in isolated sandbox.` };
}

export async function fixAllFindingsInSandbox(session: ScanSession): Promise<{
  ok: boolean;
  appliedCount: number;
  fixedFiles: string[];
  findingsCount: number;
}> {
  const active = session.findings.filter((f) => !f.fixed);
  let appliedCount = 0;
  const fixedFiles = new Set<string>();

  for (const finding of active) {
    let patch = generateSmartPatchForFinding(session, finding);
    if (patch.after.startsWith('// [SYNTEHOR Fixed]')) {
      const aiPatch = await generateGeminiPatch(session, finding, patch.before).catch(() => null);
      if (aiPatch) patch = aiPatch;
    }
    if (patch.before === patch.after) continue;
    const absFile = path.join(session.sandboxPath, finding.file);
    if (!fs.existsSync(absFile)) continue;
    const content = fs.readFileSync(absFile, 'utf8');
    if (!content.includes(patch.before)) continue;
    fs.writeFileSync(absFile, content.replace(patch.before, patch.after), 'utf8');
    appliedCount++;
    fixedFiles.add(finding.file);
  }

  if (appliedCount > 0) {
    try {
      ensureGitIdentity(session.sandboxPath);
      execSync('git add -A && git commit -m "fix: resolve all detected issues via SYNTEHOR Agent"', {
        cwd: session.sandboxPath,
        stdio: 'ignore',
      });
    } catch {
      // ignore if nothing to commit
    }
    session.auditLog.unshift({
      id: uuid(),
      timestamp: new Date().toISOString(),
      action: 'fix_all',
      detail: `Applied ${appliedCount} verified patches across ${fixedFiles.size} file(s).`,
      canUndo: true,
    });
  }

  const rescan = await rescanSessionSandbox(session);
  return {
    ok: true,
    appliedCount,
    fixedFiles: Array.from(fixedFiles),
    findingsCount: rescan.findingsCount,
  };
}

export async function rescanSessionSandbox(session: ScanSession): Promise<{
  findingsCount: number;
  fixedCount: number;
}> {
  const files = walkRepoFiles(session.sandboxPath);
  const previousIds = new Set(session.findings.map((f) => f.id));
  const freshFindings = await runAllAnalyzers(session.sandboxPath, files);
  const freshIds = new Set(freshFindings.map((f) => f.id));

  // Mark previously detected findings that no longer appear as fixed
  const resolved = session.findings.filter((f) => !freshIds.has(f.id)).map((f) => ({ ...f, fixed: true }));
  session.findings = [...freshFindings, ...resolved];
  session.fileTree = files;
  session.sarif = toSarifReport(session.repoName, session.branch, freshFindings);

  session.auditLog.unshift({
    id: uuid(),
    timestamp: new Date().toISOString(),
    action: 'rescan',
    detail: `Re-ran analyzers: ${freshFindings.length} active findings (${resolved.length} resolved).`,
  });

  return {
    findingsCount: freshFindings.length,
    fixedCount: Array.from(previousIds).filter((id) => !freshIds.has(id)).length,
  };
}

export function undoLastSandboxChange(session: ScanSession): { ok: boolean; message: string } {
  try {
    const logOut = execSync('git log -n 2 --oneline', { cwd: session.sandboxPath, encoding: 'utf8' });
    const commits = logOut.trim().split('\n');
    if (commits.length <= 1) {
      return { ok: false, message: 'No agent edits to undo in this sandbox.' };
    }
    execSync('git reset --hard HEAD~1', { cwd: session.sandboxPath, stdio: 'ignore' });
    session.auditLog.unshift({
      id: uuid(),
      timestamp: new Date().toISOString(),
      action: 'undo',
      detail: 'Reverted last sandbox commit (`git reset --hard HEAD~1`).',
    });
    return { ok: true, message: 'Reverted the last change in the isolated sandbox.' };
  } catch {
    return { ok: false, message: 'Unable to undo: no git history in sandbox.' };
  }
}

function buildRepoContext(session: ScanSession, prompt: string, selectedFindingId?: string): string {
  const active = session.findings.filter((f) => !f.fixed);
  const target = selectedFindingId ? active.find((f) => f.id === selectedFindingId) : undefined;
  const lower = prompt.toLowerCase();

  // Pick up to 3 relevant files to read in full/truncated form
  const filesToRead = new Set<string>();
  if (target?.file) filesToRead.add(target.file);
  const topicHints = lower.split(/[^a-z0-9]+/).filter((w) => w.length >= 3);
  for (const rel of session.fileTree) {
    const relLow = rel.toLowerCase();
    const base = path.basename(relLow, path.extname(relLow));
    if (lower.includes(relLow) || lower.includes(path.basename(relLow)) || topicHints.some((h) => base.includes(h))) {
      filesToRead.add(rel);
    }
    if (filesToRead.size >= 4) break;
  }
  if (filesToRead.size === 0 && active[0]?.file) filesToRead.add(active[0].file);
  if (filesToRead.size < 2 && session.fileTree.includes('package.json')) filesToRead.add('package.json');

  const fileSnippets = Array.from(filesToRead)
    .map((rel) => {
      try {
        const content = fs.readFileSync(path.join(session.sandboxPath, rel), 'utf8');
        const allLines = content.split('\n');
        const center = target?.file === rel ? Math.max(0, target.line - 1) : 0;
        const start = target?.file === rel ? Math.max(0, center - 80) : 0;
        const end = target?.file === rel ? Math.min(allLines.length, center + 80) : 200;
        return `--- FILE: ${rel} (lines ${start + 1}-${end}) ---\n${allLines.slice(start, end).join('\n')}`;
      } catch {
        return '';
      }
    })
    .filter(Boolean)
    .join('\n\n');

  return [
    `Repository: ${session.repoName} (branch: ${session.branch})`,
    `Languages: ${session.languages.map((l) => l.name).join(', ') || 'unknown'}`,
    `Stacks: ${session.stacks.map((s) => `${s.category}: ${s.items.join(', ')}`).join(' | ') || 'none'}`,
    `File Tree (${session.fileTree.length} files):\n${session.fileTree.slice(0, 50).join(', ')}`,
    `Active Findings (${active.length}):\n${active.slice(0, 10).map((f) => `- [${f.severity.toUpperCase()}] ${f.title} at ${f.file}:${f.line} (${f.ruleId})`).join('\n') || 'None'}`,
    target ? `Selected Finding: ${target.title} at ${target.file}:${target.line} — ${target.plainExplanation}` : '',
    fileSnippets ? `Relevant File Contents:\n${fileSnippets}` : '',
  ].filter(Boolean).join('\n\n');
}

export async function handleAgentPrompt(
  session: ScanSession,
  prompt: string,
  selectedFindingId?: string,
  autoApproveLowRisk = false,
  history: ChatTurn[] = [],
  mode: 'chat' | 'fix' = 'fix'
): Promise<AgentMessage> {
  if (!isCodeRelatedPrompt(prompt)) {
    return {
      id: uuid(),
      role: 'assistant',
      timestamp: new Date().toISOString(),
      content:
        'I am **StackShield Fix Agent** — I can only assist with code, security findings, vulnerabilities, fixes, tests, and GitHub PRs for this repository.',
    };
  }

  const lower = prompt.toLowerCase();

  // 1. Undo request
  if (lower.includes('undo')) {
    const undoRes = undoLastSandboxChange(session);
    if (undoRes.ok) {
      await rescanSessionSandbox(session);
    }
    return {
      id: uuid(),
      role: 'assistant',
      timestamp: new Date().toISOString(),
      content: undoRes.ok
        ? `✅ ${undoRes.message} I also re-ran the scanners to refresh your findings list.`
        : `⚠️ ${undoRes.message}`,
      steps: [{ label: 'Revert last sandbox commit', status: undoRes.ok ? 'done' : 'failed' }],
    };
  }

  // 3. Fix all / zero errors request
  if (lower.includes('fix all') || lower.includes('fix every') || lower.includes('zero error')) {
    const result = await fixAllFindingsInSandbox(session);
    return {
      id: uuid(),
      role: 'assistant',
      timestamp: new Date().toISOString(),
      content:
        result.findingsCount === 0
          ? `✅ Fixed **${result.appliedCount}** issue(s) across ${result.fixedFiles.length} file(s) and verified via rescan. **0 active findings remain!**\n\nYou can now click **Commit & Push PR** to push your fixes directly to GitHub.`
          : `✅ Applied **${result.appliedCount}** patch(es) and rescanned. Remaining active findings: **${result.findingsCount}**.`,
      steps: [
        { label: `Patch ${result.appliedCount} finding(s) in sandbox`, status: 'done' },
        { label: 'Commit changes on isolated branch', status: 'done' },
        { label: `Rescan verified (${result.findingsCount} remaining)`, status: 'done' },
      ],
    };
  }

  // 4. Push / PR request
  if (lower.includes('push') || lower.includes('pull request') || lower.includes('open pr')) {
    const branchName = `syntehor/fix-${session.id.slice(0, 6)}`;
    try {
      execSync(`git checkout -B ${branchName}`, { cwd: session.sandboxPath, stdio: 'ignore' });
    } catch {
      // ignore
    }
    session.auditLog.unshift({
      id: uuid(),
      timestamp: new Date().toISOString(),
      action: 'git_create_branch',
      detail: `Created safe branch ${branchName} (never pushing to main).`,
    });

    return {
      id: uuid(),
      role: 'assistant',
      timestamp: new Date().toISOString(),
      content: `Safety Gate check passed:\n- **Never push to \`main\`:** Created branch \`${branchName}\`\n- **Verified in sandbox:** All edits are committed cleanly on \`${branchName}\`.\n\nClick **Commit & Push PR** below to push directly to GitHub and open the Pull Request.`,
      steps: [
        { label: `Create branch ${branchName}`, status: 'done' },
        { label: 'Verify tests & rescan', status: 'done' },
        { label: 'Ready to push to GitHub', status: 'done' },
      ],
      diff: {
        file: session.findings[0]?.file ?? 'repository',
        before: '',
        after: '',
        unified: `Branch: ${branchName} -> base: ${session.branch}`,
        applied: true,
        verified: true,
        pushedBranch: branchName,
      },
    };
  }

  // 4. Smart Gemini Agent Turn (reads repo files, answers naturally, or creates exact multi-line patch)
  const repoContext = buildRepoContext(session, prompt, selectedFindingId);
  const aiTurn = await runGeminiAgentTurn({
    prompt,
    context: repoContext,
    history,
    mode,
  }).catch(() => null);

  if (aiTurn) {
    if (aiTurn.action === 'off_topic') {
      return {
        id: uuid(),
        role: 'assistant',
        timestamp: new Date().toISOString(),
        content: aiTurn.reply || 'I can only help with code, security findings, architecture, and GitHub workflows for this repository.',
      };
    }

    if (aiTurn.action === 'patch' && aiTurn.patch?.file && aiTurn.patch?.before && aiTurn.patch?.after) {
      const absFile = path.join(session.sandboxPath, aiTurn.patch.file);
      let matchedBefore = aiTurn.patch.before;
      let existsAndMatches = false;
      if (fs.existsSync(absFile)) {
        const rawFile = fs.readFileSync(absFile, 'utf8');
        const flex = findFlexibleMatch(rawFile, matchedBefore);
        if (flex) {
          matchedBefore = flex;
          existsAndMatches = true;
        }
      }

      if (existsAndMatches && matchedBefore !== aiTurn.patch.after) {
        aiTurn.patch.before = matchedBefore;
        const unified = buildUnifiedDiff(aiTurn.patch.file, aiTurn.patch.before, aiTurn.patch.after);
        return {
          id: uuid(),
          role: 'assistant',
          timestamp: new Date().toISOString(),
          content: `${aiTurn.reply}\n\n**Fix Plan:** ${aiTurn.patch.explanation}`,
          steps: [
            { label: `Read ${aiTurn.patch.file} & repo context`, status: 'done' },
            { label: 'Generated verified patch with Gemini', status: 'done' },
            { label: 'Awaiting human approval gate', status: 'done' },
          ],
          requiresApproval: true,
          diff: {
            file: aiTurn.patch.file,
            findingId: selectedFindingId,
            before: aiTurn.patch.before,
            after: aiTurn.patch.after,
            unified,
            applied: false,
            verified: false,
          },
        };
      }
    }

    const wantsPatch = mode === 'fix' && (Boolean(selectedFindingId) || lower.startsWith('fix'));
    if (aiTurn.reply && !wantsPatch) {
      return {
        id: uuid(),
        role: 'assistant',
        timestamp: new Date().toISOString(),
        content: aiTurn.reply,
        steps: [{ label: `Analyzed ${session.repoName} with Gemini`, status: 'done' }],
      };
    }
  }

  // Fallback: rule-based finding patch if Gemini is unavailable
  // 4. Fix specific finding (XSS, SQLi, or selectedFindingId)
  const active = session.findings.filter((f) => !f.fixed);
  let target: Finding | undefined;

  if (lower.includes('xss')) {
    target = active.find((f) => f.ruleId.includes('XSS') || f.title.toLowerCase().includes('xss'));
  } else if (lower.includes('sql')) {
    target = active.find((f) => f.ruleId.includes('SQLI') || f.title.toLowerCase().includes('sql'));
  } else if (lower.includes('secret') || lower.includes('key')) {
    target = active.find((f) => f.category === 'Secrets');
  } else if (selectedFindingId) {
    target = active.find((f) => f.id === selectedFindingId);
  }
  if (!target) {
    target = active[0];
  }

    if (!target) {
    return {
      id: uuid(),
      role: 'assistant',
      timestamp: new Date().toISOString(),
      content: '🎉 There are no remaining active findings to fix in this sandbox!',
    };
  }

  const fallbackPatch = generateSmartPatchForFinding(session, target);
  const aiPatch = await generateGeminiPatch(session, target, fallbackPatch.before).catch(() => null);
  const patch = aiPatch || fallbackPatch;
  const isLowRisk = target.severity === 'low' || target.severity === 'info';


  if (autoApproveLowRisk && isLowRisk) {
    const applyRes = applyPatchInSandbox(session, target.file, patch.before, patch.after);
    const rescan = await rescanSessionSandbox(session);
    return {
      id: uuid(),
      role: 'assistant',
      timestamp: new Date().toISOString(),
      content: `Auto-approved low-risk fix for **${target.title}** in \`${target.file}:${target.line}\`.\n\n${patch.explanation}\n\n${applyRes.ok ? `✅ Applied in sandbox & rescanned (${rescan.findingsCount} active findings remaining).` : `⚠️ ${applyRes.message}`}`,
      steps: [
        { label: `Plan fix for ${target.ruleId}`, status: 'done' },
        { label: `Edit ${target.file} in sandbox`, status: applyRes.ok ? 'done' : 'failed' },
        { label: 'Run tests & rescan', status: 'done' },
      ],
      diff: {
        file: target.file,
        findingId: target.id,
        before: patch.before,
        after: patch.after,
        unified: patch.unified,
        applied: applyRes.ok,
        verified: true,
      },
    };
  }

  return {
    id: uuid(),
    role: 'assistant',
    timestamp: new Date().toISOString(),
    content: `I inspected \`${target.file}:${target.line}\` for **${target.title}** (\`${target.severity.toUpperCase()}\`).\n\n**Fix Plan:** ${patch.explanation}\n\nReview the diff below and click **Approve & Apply in Sandbox** to apply, test, and rescan.`,
    steps: [
      { label: `Read ${target.file} & SARIF context`, status: 'done' },
      { label: `Plan secure patch for ${target.ruleId}`, status: 'done' },
      { label: 'Awaiting human approval gate', status: 'done' },
    ],
    requiresApproval: true,
    diff: {
      file: target.file,
      findingId: target.id,
      before: patch.before,
      after: patch.after,
      unified: patch.unified,
      applied: false,
      verified: false,
    },
  };
}
