const SKIP_DIRS = ['node_modules/', '.git/', 'dist/', 'build/', '.next/', '__pycache__/', 'vendor/'];
const LOCKFILES = new Set(['package-lock.json', 'yarn.lock', 'pnpm-lock.yaml', 'Cargo.lock', 'poetry.lock']);
const BINARY_EXTS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.pdf', '.zip', '.woff', '.woff2', '.ttf', '.exe', '.dll', '.so']);

function ghHeaders(token?: string) {
  return {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'SYNTEHOR-Agent',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

export function shouldIncludeRepoPath(filePath: string): boolean {
  if (SKIP_DIRS.some((d) => filePath.startsWith(d) || filePath.includes(`/${d}`))) return false;
  const base = filePath.split('/').pop() || '';
  if (LOCKFILES.has(base)) return false;
  const dot = base.lastIndexOf('.');
  if (dot !== -1 && BINARY_EXTS.has(base.slice(dot).toLowerCase())) return false;
  return true;
}

export async function fetchRepoFilesViaApi(
  owner: string,
  repo: string,
  branch: string,
  token?: string,
  maxFiles = 60
): Promise<{ files: { path: string; content: string }[]; rateLimited: boolean }> {
  const treeRes = await fetch(
    `[https://api.github.com/repos/$](https://api.github.com/repos/$){owner}/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`,
    { headers: ghHeaders(token) }
  );
  if (treeRes.status === 403 || treeRes.status === 429) {
    return { files: [], rateLimited: true };
  }
  if (!treeRes.ok) {
    throw new Error(`GitHub API tree fetch failed (${treeRes.status})`);
  }
  const treeData = (await treeRes.json()) as {
    tree?: { path: string; type: string; size?: number }[];
  };

  const candidates = (treeData.tree ?? [])
    .filter((n) => n.type === 'blob' && (n.size ?? 0) <= 150_000 && shouldIncludeRepoPath(n.path))
    .slice(0, maxFiles);

  const files: { path: string; content: string }[] = [];
  for (const item of candidates) {
    const fileRes = await fetch(
      `[https://api.github.com/repos/$](https://api.github.com/repos/$){owner}/${repo}/contents/${item.path.split('/').map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(branch)}`,
      { headers: ghHeaders(token) }
    );
    if (!fileRes.ok) continue;
    const fileJson = (await fileRes.json()) as { content?: string; encoding?: string };
    if (fileJson.content && fileJson.encoding === 'base64') {
      files.push({
        path: item.path,
        content: Buffer.from(fileJson.content, 'base64').toString('utf8'),
      });
    }
  }
  return { files, rateLimited: false };
}

export async function createBranchCommitAndPr(params: {
  owner: string;
  repo: string;
  baseBranch: string;
  token: string;
  changes: { path: string; content: string }[];
  commitMessage: string;
  prTitle: string;
  prBody: string;
}): Promise<{ branch: string; prUrl: string }> {
  const { owner, repo, baseBranch, token, changes, commitMessage, prTitle, prBody } = params;
  const headers = { ...ghHeaders(token), 'Content-Type': 'application/json' };
  const newBranch = `syntheor/fix-${Date.now()}`;

  const refRes = await fetch(
    `[https://api.github.com/repos/$](https://api.github.com/repos/$){owner}/${repo}/git/ref/heads/${encodeURIComponent(baseBranch)}`,
    { headers }
  );
  if (!refRes.ok) throw new Error(`Could not read base branch ${baseBranch} (${refRes.status})`);
  const refData = (await refRes.json()) as { object: { sha: string } };

  const createRefRes = await fetch(`[https://api.github.com/repos/$](https://api.github.com/repos/$){owner}/${repo}/git/refs`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ ref: `refs/heads/${newBranch}`, sha: refData.object.sha }),
  });
  if (!createRefRes.ok) throw new Error(`Could not create branch ${newBranch} (${createRefRes.status})`);

  for (const ch of changes) {
    const encodedPath = ch.path.split('/').map(encodeURIComponent).join('/');
    const existingRes = await fetch(
      `[https://api.github.com/repos/$](https://api.github.com/repos/$){owner}/${repo}/contents/${encodedPath}?ref=${encodeURIComponent(newBranch)}`,
      { headers }
    );
    const existing = existingRes.ok ? ((await existingRes.json()) as { sha?: string }) : {};
    const putRes = await fetch(`[https://api.github.com/repos/$](https://api.github.com/repos/$){owner}/${repo}/contents/${encodedPath}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        message: commitMessage,
        content: Buffer.from(ch.content, 'utf8').toString('base64'),
        branch: newBranch,
        ...(existing.sha ? { sha: existing.sha } : {}),
      }),
    });
    if (!putRes.ok) throw new Error(`Failed to commit ${ch.path} (${putRes.status})`);
  }

  const prRes = await fetch(`[https://api.github.com/repos/$](https://api.github.com/repos/$){owner}/${repo}/pulls`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ title: prTitle, body: prBody, head: newBranch, base: baseBranch }),
  });
  if (!prRes.ok) throw new Error(`Failed to open Pull Request (${prRes.status})`);
  const prData = (await prRes.json()) as { html_url: string };

  return { branch: newBranch, prUrl: prData.html_url };
}
