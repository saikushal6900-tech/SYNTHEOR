import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import type { ScanSession } from '../src/types/index.js';
import { walkRepoFiles } from './stackDetector.js';
import { createBranchCommitAndPr } from './githubApi.js';

export const WRITE_TOOLS = new Set(['edit_file', 'create_file', 'delete_file', 'open_pr']);

function findFlexibleMatch(fileContent: string, snippet: string): string | null {
  if (!snippet) return null;
  if (fileContent.includes(snippet)) return snippet;
  const trimmed = snippet.trim();
  if (trimmed && fileContent.includes(trimmed)) return trimmed;
  const fileLines = fileContent.split('\n');
  const snipLines = trimmed.split('\n').map((l) => l.trim()).filter(Boolean);
  if (snipLines.length === 0) return null;
  for (let i = 0; i <= fileLines.length - snipLines.length; i++) {
    if (snipLines.every((sl, j) => fileLines[i + j].trim() === sl)) {
      return fileLines.slice(i, i + snipLines.length).join('\n');
    }
  }
  return null;
}

function resolveSafe(sandboxPath: string, relPath: string): string {
  const root = path.resolve(sandboxPath);
  const abs = path.resolve(root, relPath);
  if (!abs.startsWith(root + path.sep) && abs !== root) throw new Error(`Path traversal blocked: ${relPath}`);
  return abs;
}

export function extractMentionedFiles(prompt: string, fileTree: string[]): string[] {
  const matches = new Set<string>();
  const atRefs = prompt.match(/@([A-Za-z0-9_./-]+)/g) || [];
  for (const ref of atRefs) {
    const clean = ref.slice(1);
    const hit = fileTree.find((f) => f === clean || f.endsWith(`/${clean}`));
    if (hit) matches.add(hit);
  }
  return Array.from(matches);
}

export function executeReadOnlyTool(session: ScanSession, name: string, args: Record<string, unknown>): string {
  if (name === 'list_files') {
    const prefix = String(args.path || '').replace(/^\/+/, '');
    const files = walkRepoFiles(session.sandboxPath).filter((f) => !prefix || f.startsWith(prefix));
    return JSON.stringify(files.slice(0, 120));
  }
  if (name === 'read_file') {
    const rel = String(args.path || '');
    const abs = resolveSafe(session.sandboxPath, rel);
    if (!fs.existsSync(abs)) return `Error: File not found: ${rel}`;
    const lines = fs.readFileSync(abs, 'utf8').split('\n');
    const start = Math.max(1, Number(args.start_line) || 1);
    const end = Math.min(lines.length, Number(args.end_line) || Math.min(lines.length, start + 150));
    return lines.slice(start - 1, end).map((l, idx) => `${start + idx}: ${l}`).join('\n');
  }
  if (name === 'search_code') {
    const pattern = String(args.pattern || '').trim();
    if (!pattern) return 'Error: pattern is required';
    const hits: string[] = [];
    for (const rel of walkRepoFiles(session.sandboxPath)) {
      try {
        const lines = fs.readFileSync(path.join(session.sandboxPath, rel), 'utf8').split('\n');
        lines.forEach((l, i) => {
          if (l.toLowerCase().includes(pattern.toLowerCase()) && hits.length < 30) hits.push(`${rel}:${i + 1}: ${l.trim().slice(0, 140)}`);
        });
      } catch {}
    }
    return hits.length ? hits.join('\n') : `No matches for "${pattern}"`;
  }
  if (name === 'run_checks') {
    const results: string[] = [];
    for (const rel of walkRepoFiles(session.sandboxPath).slice(0, 40)) {
      if (rel.endsWith('.json')) {
        try { JSON.parse(fs.readFileSync(path.join(session.sandboxPath, rel), 'utf8')); }
        catch (err) { results.push(`JSON error in ${rel}: ${err instanceof Error ? err.message : 'invalid'}`); }
      } else if (rel.endsWith('.js') || rel.endsWith('.mjs')) {
        try { execFileSync('node', ['--check', path.join(session.sandboxPath, rel)], { stdio: 'pipe' }); }
        catch (err) { results.push(`JS syntax error in ${rel}: ${err instanceof Error ? err.message : 'failed'}`); }
      }
    }
    return results.length === 0 ? 'Syntax checks passed.' : results.join('\n');
  }
  return `Unknown tool: ${name}`;
}

export async function previewOrApplyWriteTool(
  session: ScanSession,
  name: string,
  args: Record<string, unknown>,
  approved: boolean,
  githubToken?: string
): Promise<{ ok: boolean; needsApproval?: boolean; file?: string; before?: string; after?: string; message: string; prUrl?: string }> {
  if (name === 'edit_file') {
    const rel = String(args.path || '');
    const oldSnip = String(args.old_snippet || '');
    const newSnip = String(args.new_snippet || '');
    const abs = resolveSafe(session.sandboxPath, rel);
    if (!fs.existsSync(abs)) return { ok: false, message: `File not found: ${rel}` };
    const content = fs.readFileSync(abs, 'utf8');
    const matched = findFlexibleMatch(content, oldSnip);
    if (!matched) return { ok: false, message: `old_snippet not found in ${rel}` };
    if (!approved) return { ok: true, needsApproval: true, file: rel, before: matched, after: newSnip, message: `Approval required to edit ${rel}` };
    fs.writeFileSync(abs, content.replace(matched, newSnip), 'utf8');
    return { ok: true, file: rel, before: matched, after: newSnip, message: `Edited ${rel} in sandbox.` };
  }
  if (name === 'open_pr') {
    if (!approved) return { ok: true, needsApproval: true, message: 'Approval required to push branch and open Pull Request.' };
    if (!githubToken) return { ok: false, message: 'GitHub login required.' };
    const [owner, repo] = session.repoName.split('/');
    const edited = Array.from(new Set(session.auditLog.filter((a) => a.action === 'edit_file' && a.file).map((a) => a.file!)));
    const changes = edited.filter((f) => fs.existsSync(resolveSafe(session.sandboxPath, f))).map((f) => ({ path: f, content: fs.readFileSync(resolveSafe(session.sandboxPath, f), 'utf8') }));
    if (changes.length === 0) return { ok: false, message: 'No applied edits to commit.' };
    const { branch, prUrl } = await createBranchCommitAndPr({
      owner, repo, baseBranch: session.branch || 'main', token: githubToken, changes,
      commitMessage: String(args.title || 'fix: SYNTEHOR verified security fixes'),
      prTitle: String(args.title || 'fix: SYNTEHOR automated security fixes'),
      prBody: String(args.body || `Automated fixes across ${changes.map((c) => c.path).join(', ')}`),
    });
    return { ok: true, prUrl, message: `Opened PR on ${branch}: ${prUrl}` };
  }
  return { ok: false, message: `Unsupported write tool: ${name}` };
}
