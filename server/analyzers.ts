import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { Finding, FindingCategory, Severity } from '../src/types/index.js';
import { askGeminiJson } from './gemini.js';

const execFileAsync = promisify(execFile);

interface PatternRule {
  ruleId: string;
  title: string;
  category: FindingCategory;
  severity: Severity;
  tool: string;
  extensions: string[];
  regex: RegExp;
  description: string;
  plainExplanation: string;
  exploitability: string;
  buildPatch?: (lineText: string) => { before: string; after: string; summary: string } | undefined;
}

const RULES: PatternRule[] = [
  // Security (SAST)
  {
    ruleId: 'SAST-SQLI-001',
    title: 'Potential SQL Injection via string interpolation',
    category: 'Security',
    severity: 'critical',
    tool: 'Semgrep / SAST',
    extensions: ['.js', '.ts', '.jsx', '.tsx', '.py', '.php', '.rb', '.go', '.java'],
    regex: /(SELECT|INSERT|UPDATE|DELETE)\s+.*(\$\{|\+\s*[a-zA-Z_]|%s|f["'])/i,
    description: 'Unsanitized user input appears to be concatenated or interpolated directly into a SQL query.',
    plainExplanation: 'An attacker could inject arbitrary SQL commands (e.g., `OR 1=1`) to read, modify, or delete database records.',
    exploitability: 'High — directly exploitable if request parameters reach this query without parameterized bindings.',
    buildPatch: (line) => {
      if (line.includes('`') && line.includes('${')) {
        return {
          before: line.trim(),
          after: '// Use parameterized query placeholders instead of template interpolation\nconst query = "SELECT * FROM users WHERE id = ?"; // pass [userId] as params',
          summary: 'Replace string-interpolated SQL query with parameterized binding.',
        };
      }
      return undefined;
    },
  },
  {
    ruleId: 'SAST-XSS-002',
    title: 'Cross-Site Scripting (XSS) via unsafe HTML sink',
    category: 'Security',
    severity: 'high',
    tool: 'ESLint-Security / Semgrep',
    extensions: ['.js', '.ts', '.jsx', '.tsx', '.html', '.vue', '.svelte'],
    regex: /(dangerouslySetInnerHTML|\.innerHTML\s*=|document\.write\s*\()/,
    description: 'Direct DOM HTML injection sink detected without sanitization.',
    plainExplanation: 'If untrusted data reaches `innerHTML` or `dangerouslySetInnerHTML`, attackers can execute arbitrary JavaScript in user browsers.',
    exploitability: 'High — exploitable whenever user-controlled strings or URL params flow into this sink.',
    buildPatch: (line) => {
      if (line.includes('.innerHTML')) {
        return {
          before: line.trim(),
          after: line.trim().replace('.innerHTML', '.textContent'),
          summary: 'Replace unsafe `.innerHTML` assignment with `.textContent` to prevent XSS.',
        };
      }
      if (line.includes('dangerouslySetInnerHTML')) {
        return {
          before: line.trim(),
          after: '{/* Sanitize HTML with DOMPurify.sanitize(...) or render plain text */}',
          summary: 'Remove raw `dangerouslySetInnerHTML` or wrap with `DOMPurify.sanitize`.',
        };
      }
      return undefined;
    },
  },
  {
    ruleId: 'SAST-CMDI-003',
    title: 'Command Injection risk in shell execution',
    category: 'Security',
    severity: 'critical',
    tool: 'Bandit / Semgrep',
    extensions: ['.js', '.ts', '.py', '.rb', '.php', '.go'],
    regex: /(exec\s*\(\s*`.*\$\{|os\.system\s*\(|subprocess\.(run|Popen|call)\s*\(.*shell\s*=\s*True|child_process\.exec\s*\()/,
    description: 'Shell command execution with dynamic input or `shell=True` enabled.',
    plainExplanation: 'Running a shell with interpolated strings allows attackers to append `; rm -rf /` or exfiltrate secrets.',
    exploitability: 'Critical — remote code execution (RCE) if any argument is user-influenced.',
    buildPatch: (line) => {
      if (line.includes('shell=True')) {
        return {
          before: line.trim(),
          after: line.trim().replace(/shell\s*=\s*True/, 'shell=False'),
          summary: 'Disable `shell=True` and pass command arguments as an array.',
        };
      }
      if (line.includes('exec(')) {
        return {
          before: line.trim(),
          after: line.trim().replace('exec(', 'execFile('),
          summary: 'Switch from `exec()` to `execFile()` with an explicit argument array.',
        };
      }
      return undefined;
    },
  },
  {
    ruleId: 'SAST-EVAL-004',
    title: 'Dynamic code execution via eval() or new Function()',
    category: 'Security',
    severity: 'high',
    tool: 'Semgrep / SAST',
    extensions: ['.js', '.ts', '.jsx', '.tsx', '.py', '.php'],
    regex: /\b(eval|new Function)\s*\(/,
    description: 'Use of `eval()` or `new Function()` executes arbitrary strings as code.',
    plainExplanation: 'Dynamic code evaluation opens code-injection vulnerabilities and blocks static optimization.',
    exploitability: 'Medium-High — exploitable if evaluated string contains any external input.',
    buildPatch: (line) => ({
      before: line.trim(),
      after: line.trim().replace(/\beval\s*\(/, 'JSON.parse('),
      summary: 'Replace `eval()` with safe structured parsing (`JSON.parse`).',
    }),
  },
  // Secrets Detection
  {
    ruleId: 'SEC-AWS-001',
    title: 'Hardcoded AWS Access Key ID detected',
    category: 'Secrets',
    severity: 'critical',
    tool: 'Gitleaks / TruffleHog',
    extensions: ['.js', '.ts', '.py', '.env', '.yml', '.yaml', '.json', '.go', '.java', '.rb', '.php', '.tf'],
    regex: /\bAKIA[0-9A-Z]{16}\b/,
    description: 'An AWS IAM Access Key ID (`AKIA...`) is hardcoded in source code.',
    plainExplanation: 'Anyone with read access to this repository can use this key to access AWS resources.',
    exploitability: 'Critical — immediate cloud credential compromise.',
    buildPatch: (line) => ({
      before: line.trim(),
      after: line.trim().replace(/["']?AKIA[0-9A-Z]{16}["']?/, 'process.env.AWS_ACCESS_KEY_ID ?? ""'),
      summary: 'Move hardcoded AWS Access Key to environment variable `AWS_ACCESS_KEY_ID`.',
    }),
  },
  {
    ruleId: 'SEC-TOKEN-002',
    title: 'Hardcoded API Secret / JWT Signing Key',
    category: 'Secrets',
    severity: 'high',
    tool: 'Gitleaks',
    extensions: ['.js', '.ts', '.py', '.go', '.java', '.rb', '.php', '.env', '.yml', '.yaml'],
    regex: /(jwt_secret|api_secret|secret_key|private_key|auth_token|stripe_key|github_token)\s*[:=]\s*["'][A-Za-z0-9_\-\/+]{12,}["']/i,
    description: 'A sensitive secret or signing key is committed as a string literal.',
    plainExplanation: 'Hardcoded secrets allow attackers to forge tokens or impersonate your service.',
    exploitability: 'High — exposed in git history and any build artifacts.',
    buildPatch: (line) => {
      const varMatch = line.match(/([a-zA-Z0-9_]+)\s*[:=]/);
      const envName = (varMatch?.[1] || 'APP_SECRET').toUpperCase();
      return {
        before: line.trim(),
        after: line.trim().replace(/["'][A-Za-z0-9_\-\/+]{12,}["']/, `process.env.${envName} ?? ""`),
        summary: `Load \`${envName}\` from environment variables instead of hardcoding.`,
      };
    },
  },
  // IaC & Containers
  {
    ruleId: 'IAC-DOCKER-001',
    title: 'Container image uses mutable `:latest` tag',
    category: 'Security',
    severity: 'medium',
    tool: 'Hadolint / Trivy',
    extensions: ['Dockerfile', '.dockerfile'],
    regex: /^FROM\s+[^\s:]+(:latest)?\s*$/i,
    description: 'Base image does not pin an immutable version or digest.',
    plainExplanation: 'Using `:latest` makes builds non-reproducible and can silently pull breaking or vulnerable base layers.',
    exploitability: 'Low-Medium — supply-chain drift risk.',
    buildPatch: (line) => ({
      before: line.trim(),
      after: line.trim().replace(/:latest\b/i, ':20-alpine') + (line.includes(':') ? '' : ':20-alpine'),
      summary: 'Pin base Docker image to an explicit version tag.',
    }),
  },
  {
    ruleId: 'IAC-GHA-002',
    title: 'GitHub Actions workflow uses unpinned action ref',
    category: 'Security',
    severity: 'medium',
    tool: 'Checkov / Workflow Audit',
    extensions: ['.yml', '.yaml'],
    regex: /uses:\s*[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+@(main|master|v\d+)\s*$/,
    description: 'GitHub Action is referenced by a mutable branch/tag instead of a full commit SHA.',
    plainExplanation: 'If an upstream action tag is hijacked, your CI/CD secrets could be exfiltrated.',
    exploitability: 'Medium — CI/CD supply-chain vector.',
  },
  // Code Quality & Bugs
  {
    ruleId: 'QUAL-CATCH-001',
    title: 'Empty catch block silently swallows errors',
    category: 'Code error',
    severity: 'medium',
    tool: 'ESLint / Ruff',
    extensions: ['.js', '.ts', '.jsx', '.tsx', '.java', '.cs'],
    regex: /catch\s*\([^)]*\)\s*\{\s*\}/,
    description: 'Exceptions are caught and ignored with no logging or recovery.',
    plainExplanation: 'Silent failures hide bugs, security exceptions, and data corruption in production.',
    exploitability: 'Low — reliability and observability defect.',
    buildPatch: (line) => ({
      before: line.trim(),
      after: line.trim().replace(/\{\s*\}/, '{ console.error("Unhandled error:", err); }'),
      summary: 'Log caught error instead of silently swallowing it.',
    }),
  },
  {
    ruleId: 'QUAL-TODO-002',
    title: 'Unresolved FIXME / Security TODO in production path',
    category: 'Code error',
    severity: 'low',
    tool: 'Ruff / Linter',
    extensions: ['.js', '.ts', '.jsx', '.tsx', '.py', '.go', '.java', '.rs'],
    regex: /(\/\/|#)\s*(FIXME|HACK|XXX):/i,
    description: 'Developer left a FIXME/HACK marker indicating incomplete or fragile logic.',
    plainExplanation: 'Unresolved FIXME markers often indicate edge cases or temporary workarounds left in production.',
    exploitability: 'Info/Low — code quality and maintainability issue.',
  },
  {
    ruleId: 'QUAL-CONSOLE-003',
    title: 'Debug console.log left in source',
    category: 'Code error',
    severity: 'info',
    tool: 'ESLint',
    extensions: ['.js', '.ts', '.jsx', '.tsx'],
    regex: /\bconsole\.log\s*\(.*password|token|secret/i,
    description: 'Sensitive variable may be logged to stdout via `console.log`.',
    plainExplanation: 'Logging credentials or tokens leaks secrets into log aggregators.',
    exploitability: 'Medium — credential exposure in application logs.',
    buildPatch: (line) => ({
      before: line.trim(),
      after: '// [REDACTED] Sensitive debug log removed by StackShield',
      summary: 'Remove debug log containing sensitive keywords.',
    }),
  },
];

function checkDependencies(rootDir: string, files: string[]): Finding[] {
  const findings: Finding[] = [];
  const pkgFiles = files.filter((f) => path.basename(f) === 'package.json');

  const knownVulnPackages: Record<string, { versionHint: string; severity: Severity; advisory: string; fixedVersion: string }> = {
    lodash: { versionHint: '<4.17.21', severity: 'high', advisory: 'Prototype Pollution in lodash', fixedVersion: '^4.17.21' },
    minimist: { versionHint: '<1.2.6', severity: 'high', advisory: 'Prototype Pollution in minimist', fixedVersion: '^1.2.8' },
    axios: { versionHint: '<1.6.0', severity: 'medium', advisory: 'CSRF / SSRF vulnerability in older axios', fixedVersion: '^1.7.7' },
    jsonwebtoken: { versionHint: '<9.0.0', severity: 'high', advisory: 'Insecure key retrieval / algorithm confusion in jsonwebtoken', fixedVersion: '^9.0.2' },
    express: { versionHint: '<4.19.2', severity: 'medium', advisory: 'Open redirect vulnerability in older Express', fixedVersion: '^4.21.1' },
  };

  for (const rel of pkgFiles) {
    try {
      const raw = fs.readFileSync(path.join(rootDir, rel), 'utf8');
      const lines = raw.split('\n');
      const parsed = JSON.parse(raw) as {
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
      };
      const allDeps = { ...parsed.dependencies, ...parsed.devDependencies };

      for (const [pkg, ver] of Object.entries(allDeps)) {
        const vuln = knownVulnPackages[pkg];
        if (!vuln) continue;
        // Flag if pinned to older major/minor or wildcard
        const isOld =
          ver.includes('*') ||
          (pkg === 'lodash' && !ver.includes('4.17.21')) ||
          (pkg === 'jsonwebtoken' && /^[\^~]?[0-8]\./.test(ver)) ||
          (pkg === 'axios' && /^[\^~]?0\./.test(ver)) ||
          (pkg === 'minimist' && /^[\^~]?0\./.test(ver));

        if (isOld) {
          const lineIdx = lines.findIndex((l) => l.includes(`"${pkg}"`));
          const lineNum = lineIdx >= 0 ? lineIdx + 1 : 1;
          const lineText = lines[lineIdx] || `"${pkg}": "${ver}"`;
          findings.push({
            id: `dep-${rel}-${pkg}`,
            ruleId: `SCA-${pkg.toUpperCase()}`,
            title: `Vulnerable dependency: ${pkg}@${ver}`,
            description: `${vuln.advisory} (affected ${vuln.versionHint}).`,
            plainExplanation: `The package \`${pkg}\` (${ver}) has known security advisories. Upgrading to \`${vuln.fixedVersion}\` resolves this.`,
            exploitability: 'Depends on reachability — upgrade recommended.',
            category: 'Dependencies',
            severity: vuln.severity,
            file: rel,
            line: lineNum,
            snippet: lineText.trim(),
            tool: 'OSV-Scanner / npm audit',
            suggestedPatch: {
              before: lineText.trim(),
              after: lineText.trim().replace(ver, vuln.fixedVersion),
              summary: `Upgrade \`${pkg}\` from \`${ver}\` to \`${vuln.fixedVersion}\`.`,
            },
          });
        }
      }
    } catch {
      // ignore invalid package.json
    }
  }

  // Also check Python requirements.txt
  const reqFiles = files.filter((f) => path.basename(f) === 'requirements.txt');
  for (const rel of reqFiles) {
    try {
      const lines = fs.readFileSync(path.join(rootDir, rel), 'utf8').split('\n');
      lines.forEach((line, idx) => {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) return;
        if (/^(flask|django|requests|pyyaml)==0\.|pyyaml<5\.4/i.test(trimmed)) {
          findings.push({
            id: `dep-${rel}-${idx}`,
            ruleId: 'SCA-PY-001',
            title: `Outdated Python dependency: ${trimmed}`,
            description: 'Pinned to an older release with known CVEs.',
            plainExplanation: `\`${trimmed}\` is pinned to a legacy version. Update to the latest patched release.`,
            exploitability: 'Medium — check CVE applicability.',
            category: 'Dependencies',
            severity: 'medium',
            file: rel,
            line: idx + 1,
            snippet: trimmed,
            tool: 'pip-audit / OSV-Scanner',
          });
        }
      });
    } catch {
      // ignore
    }
  }

  return findings;
}

async function runOptionalExternalTools(rootDir: string): Promise<Finding[]> {
  // Best-effort check for npm audit if package-lock.json exists
  const lockPath = path.join(rootDir, 'package-lock.json');
  if (!fs.existsSync(lockPath)) return [];
  try {
    const { stdout } = await execFileAsync('npm', ['audit', '--json'], {
      cwd: rootDir,
      timeout: 8000,
    });
    const data = JSON.parse(stdout) as {
      vulnerabilities?: Record<string, { severity?: string; via?: unknown[] }>;
    };
    const out: Finding[] = [];
    if (data.vulnerabilities) {
      for (const [pkg, info] of Object.entries(data.vulnerabilities).slice(0, 10)) {
        const sev = (info.severity as Severity) || 'medium';
        out.push({
          id: `npmaudit-${pkg}`,
          ruleId: 'NPM-AUDIT',
          title: `npm audit: ${pkg} (${sev})`,
          description: `Vulnerability reported by npm audit for package ${pkg}.`,
          plainExplanation: `Run \`npm audit fix\` or update \`${pkg}\` to a patched version.`,
          exploitability: 'Reported by npm advisory database.',
          category: 'Dependencies',
          severity: ['critical', 'high', 'medium', 'low'].includes(sev) ? sev : 'medium',
          file: 'package.json',
          line: 1,
          snippet: `"${pkg}"`,
          tool: 'npm audit',
        });
      }
    }
    return out;
  } catch {
    return [];
  }
}


async function runGeminiDeepReview(rootDir: string, files: string[]): Promise<Finding[]> {
  const codeExts = new Set(['.ts', '.tsx', '.js', '.jsx', '.py', '.go', '.java', '.php', '.rb']);
  const candidateFiles = files
    .filter((f) => codeExts.has(path.extname(f).toLowerCase()) && !f.includes('test') && !f.includes('.min.'))
    .slice(0, 5);

  if (candidateFiles.length === 0) return [];

  const bundle = candidateFiles
    .map((rel) => {
      try {
        const content = fs.readFileSync(path.join(rootDir, rel), 'utf8');
        if (content.length > 12000) return '';
        const numbered = content.split('\n').slice(0, 120).map((l, i) => `${i + 1}: ${l}`).join('\n');
        return `=== FILE: ${rel} ===\n${numbered}`;
      } catch {
        return '';
      }
    })
    .filter(Boolean)
    .join('\n\n');

  if (!bundle) return [];

  interface AiIssue {
    file: string;
    line: number;
    title: string;
    severity: Severity;
    category: FindingCategory;
    plainExplanation: string;
    snippet: string;
  }

  const result = await askGeminiJson<{ issues?: AiIssue[] }>(
    `Review these source files for real security vulnerabilities, auth/validation gaps, or logic bugs that simple regex rules miss. Return JSON: {"issues": [{"file": "...", "line": 1, "title": "...", "severity": "critical|high|medium|low", "category": "Security|Code error", "plainExplanation": "...", "snippet": "exact single line"}]}. Return at most 5 high-signal issues.`,
    bundle
  ).catch(() => null);

  if (!result?.issues || !Array.isArray(result.issues)) return [];

  return result.issues
    .filter((i) => i.file && i.line && i.title)
    .slice(0, 5)
    .map((i, idx) => ({
      id: `AI-REV-${idx}-${i.file}-${i.line}`.replace(/[^a-zA-Z0-9_-]/g, '_'),
      ruleId: `AI-REVIEW-${idx + 1}`,
      title: i.title,
      description: i.plainExplanation,
      plainExplanation: i.plainExplanation,
      exploitability: 'Identified by Gemini AI deep code review.',
      category: i.category === 'Code error' ? 'Code error' : 'Security',
      severity: ['critical', 'high', 'medium', 'low', 'info'].includes(i.severity) ? i.severity : 'medium',
      file: i.file,
      line: Number(i.line) || 1,
      snippet: (i.snippet || '').trim().slice(0, 180),
      tool: 'Gemini AI Deep Review',
    }));
}

export async function runAllAnalyzers(rootDir: string, files: string[]): Promise<Finding[]> {
  const findings: Finding[] = [];
  const seen = new Set<string>();

  // Parallel analyzer tasks
  const [depFindings, extFindings, aiFindings] = await Promise.all([
    Promise.resolve(checkDependencies(rootDir, files)),
    runOptionalExternalTools(rootDir),
    runGeminiDeepReview(rootDir, files),
  ]);

  for (const f of [...depFindings, ...extFindings, ...aiFindings]) {
    const key = `${f.ruleId}:${f.file}:${f.line}`;
    if (!seen.has(key)) {
      seen.add(key);
      findings.push(f);
    }
  }

  // SAST, Secrets, IaC, Code Quality across source files
  for (const rel of files) {
    const base = path.basename(rel);
    const ext = path.extname(rel).toLowerCase();
    const fullPath = path.join(rootDir, rel);

    let content: string;
    try {
      const stat = fs.statSync(fullPath);
      if (stat.size > 250_000) continue; // skip huge minified files
      content = fs.readFileSync(fullPath, 'utf8');
    } catch {
      continue;
    }

    const lines = content.split('\n');
    for (const rule of RULES) {
      const matchesExt =
        rule.extensions.includes(ext) ||
        rule.extensions.includes(base) ||
        (base.startsWith('.env') && rule.extensions.includes('.env'));
      if (!matchesExt) continue;

      lines.forEach((lineText, idx) => {
        if (rule.regex.test(lineText)) {
          const lineNum = idx + 1;
          const key = `${rule.ruleId}:${rel}:${lineNum}`;
          if (seen.has(key)) return;
          seen.add(key);

          const patch = rule.buildPatch?.(lineText);
          findings.push({
            id: `${rule.ruleId}-${rel}-${lineNum}`.replace(/[^a-zA-Z0-9_-]/g, '_'),
            ruleId: rule.ruleId,
            title: rule.title,
            description: rule.description,
            plainExplanation: rule.plainExplanation,
            exploitability: rule.exploitability,
            category: rule.category,
            severity: rule.severity,
            file: rel,
            line: lineNum,
            snippet: lineText.trim().slice(0, 180),
            tool: rule.tool,
            suggestedPatch: patch,
          });
        }
      });
    }
  }

  // Sort by severity
  const order: Record<Severity, number> = {
    critical: 0,
    high: 1,
    medium: 2,
    low: 3,
    info: 4,
  };
  findings.sort((a, b) => order[a.severity] - order[b.severity]);
  return findings;
}

export function toSarifReport(repoName: string, branch: string, findings: Finding[]) {
  return {
    $schema: 'https://raw.githubusercontent.com/oasis-tcs/sarif-spec/master/Schemata/sarif-schema-2.1.0.json',
    version: '2.1.0',
    runs: [
      {
        tool: {
          driver: {
            name: 'StackShield Multi-Stack Reviewer',
            informationUri: 'https://github.com/stackshield',
            version: '1.0.0',
            rules: Array.from(new Map(findings.map((f) => [f.ruleId, f])).values()).map((f) => ({
              id: f.ruleId,
              name: f.title,
              shortDescription: { text: f.title },
              fullDescription: { text: f.description },
              properties: { category: f.category, severity: f.severity },
            })),
          },
        },
        properties: {
          repository: repoName,
          branch,
          generatedAt: new Date().toISOString(),
        },
        results: findings.map((f) => ({
          ruleId: f.ruleId,
          level: f.severity === 'critical' || f.severity === 'high' ? 'error' : f.severity === 'medium' ? 'warning' : 'note',
          message: { text: `${f.title} — ${f.plainExplanation}` },
          locations: [
            {
              physicalLocation: {
                artifactLocation: { uri: f.file },
                region: { startLine: f.line },
              },
            },
          ],
        })),
      },
    ],
  };
}
