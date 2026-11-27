import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

/**
 * Populates an isolated sandbox directory with a realistic multi-stack
 * repository when network cloning is unavailable or for instant demo testing.
 */
export function createSampleRepoInSandbox(sandboxPath: string, repoName: string) {
  fs.mkdirSync(path.join(sandboxPath, 'src', 'routes'), { recursive: true });
  fs.mkdirSync(path.join(sandboxPath, 'src', 'components'), { recursive: true });
  fs.mkdirSync(path.join(sandboxPath, 'services'), { recursive: true });
  fs.mkdirSync(path.join(sandboxPath, '.github', 'workflows'), { recursive: true });

  fs.writeFileSync(
    path.join(sandboxPath, 'package.json'),
    JSON.stringify(
      {
        name: repoName,
        version: '1.0.0',
        scripts: {
          test: 'node --test',
          lint: 'echo "Lint passed"',
        },
        dependencies: {
          express: '^4.18.2',
          react: '^18.3.1',
          lodash: '4.17.19',
          jsonwebtoken: '^8.5.1',
          pg: '^8.11.0',
        },
        devDependencies: {
          typescript: '^5.5.0',
          tailwindcss: '^3.4.0',
        },
      },
      null,
      2
    )
  );

  fs.writeFileSync(
    path.join(sandboxPath, 'src', 'routes', 'users.ts'),
    `import type { Request, Response } from 'express';

const JWT_SECRET = "super_hardcoded_jwt_signing_key_2025";

export async function getUserById(req: Request, res: Response, db: any) {
  const userId = req.params.id;
  // FIXME: validate userId before querying
  const sql = \`SELECT id, email, role FROM users WHERE id = \${userId}\`;
  try {
    const result = await db.query(sql);
    return res.json({ user: result.rows[0], tokenSeed: JWT_SECRET.slice(0, 4) });
  } catch (err) {}
}
`
  );

  fs.writeFileSync(
    path.join(sandboxPath, 'src', 'components', 'CommentPreview.tsx'),
    `import React from 'react';

export function CommentPreview({ htmlBody }: { htmlBody: string }) {
  return (
    <div className="p-4 rounded bg-zinc-900 text-zinc-100">
      <div dangerouslySetInnerHTML={{ __html: htmlBody }} />
    </div>
  );
}
`
  );

  fs.writeFileSync(
    path.join(sandboxPath, 'services', 'worker.py'),
    `import subprocess

AWS_ACCESS_KEY = "AKIAIOSFODNN7EXAMPLE"

def run_health_check(host: str):
    # Executes ping in shell
    return subprocess.run(f"ping -c 1 {host}", shell=True, capture_output=True)
`
  );

  fs.writeFileSync(
    path.join(sandboxPath, 'Dockerfile'),
    `FROM node:latest
WORKDIR /app
COPY . .
RUN npm install
CMD ["node", "dist/index.js"]
`
  );

  fs.writeFileSync(
    path.join(sandboxPath, '.github', 'workflows', 'ci.yml'),
    `name: CI
on: [push, pull_request]
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: npm test
`
  );

  try {
    execSync('git init -b main && git config user.email "agent@stackshield.dev" && git config user.name "StackShield" && git add . && git commit -m "Initial repository snapshot"', {
      cwd: sandboxPath,
      stdio: 'ignore',
    });
  } catch {
    // ignore if git init fails
  }
}
