import fs from 'node:fs';
import path from 'node:path';
import type { LanguageStat, StackInfo } from '../src/types/index.js';

const EXT_TO_LANG: Record<string, { name: string; color: string }> = {
  '.ts': { name: 'TypeScript', color: '#3178c6' },
  '.tsx': { name: 'TypeScript', color: '#3178c6' },
  '.js': { name: 'JavaScript', color: '#f7df1e' },
  '.jsx': { name: 'JavaScript', color: '#f7df1e' },
  '.mjs': { name: 'JavaScript', color: '#f7df1e' },
  '.cjs': { name: 'JavaScript', color: '#f7df1e' },
  '.py': { name: 'Python', color: '#3572A5' },
  '.go': { name: 'Go', color: '#00ADD8' },
  '.rs': { name: 'Rust', color: '#dea584' },
  '.java': { name: 'Java', color: '#b07219' },
  '.kt': { name: 'Kotlin', color: '#A97BFF' },
  '.swift': { name: 'Swift', color: '#F05138' },
  '.cs': { name: 'C#', color: '#178600' },
  '.cpp': { name: 'C++', color: '#f34b7d' },
  '.c': { name: 'C', color: '#555555' },
  '.rb': { name: 'Ruby', color: '#701516' },
  '.php': { name: 'PHP', color: '#4F5D95' },
  '.dart': { name: 'Dart', color: '#00B4AB' },
  '.gd': { name: 'GDScript', color: '#355570' },
  '.html': { name: 'HTML', color: '#e34c26' },
  '.css': { name: 'CSS', color: '#563d7c' },
  '.scss': { name: 'SCSS', color: '#c6538c' },
  '.vue': { name: 'Vue', color: '#41b883' },
  '.svelte': { name: 'Svelte', color: '#ff3e00' },
  '.sql': { name: 'SQL', color: '#e38c00' },
  '.tf': { name: 'Terraform', color: '#7b42bc' },
  '.sh': { name: 'Shell', color: '#89e051' },
  '.yml': { name: 'YAML', color: '#cb171e' },
  '.yaml': { name: 'YAML', color: '#cb171e' },
  '.v': { name: 'Verilog', color: '#b2b7f8' },
  '.vhd': { name: 'VHDL', color: '#adb2cb' },
};

const IGNORE_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  '.next',
  '__pycache__',
  '.venv',
  'venv',
  'target',
  'vendor',
]);

export function walkRepoFiles(rootDir: string): string[] {
  const results: string[] = [];

  function walk(dir: string) {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (IGNORE_DIRS.has(entry.name)) continue;
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.isFile()) {
        results.push(path.relative(rootDir, fullPath));
      }
    }
  }

  walk(rootDir);
  return results.sort();
}

export function detectLanguagesAndStacks(
  rootDir: string,
  files: string[]
): { languages: LanguageStat[]; stacks: StackInfo[] } {
  const bytesByLang = new Map<string, { bytes: number; color: string }>();

  for (const rel of files) {
    const ext = path.extname(rel).toLowerCase();
    const lang = EXT_TO_LANG[ext];
    if (!lang) continue;
    try {
      const stat = fs.statSync(path.join(rootDir, rel));
      const prev = bytesByLang.get(lang.name) ?? { bytes: 0, color: lang.color };
      prev.bytes += Math.max(stat.size, 1);
      bytesByLang.set(lang.name, prev);
    } catch {
      // ignore
    }
  }

  const totalBytes = Array.from(bytesByLang.values()).reduce((sum, v) => sum + v.bytes, 0) || 1;
  const languages: LanguageStat[] = Array.from(bytesByLang.entries())
    .map(([name, info]) => ({
      name,
      bytes: info.bytes,
      color: info.color,
      percentage: Math.round((info.bytes / totalBytes) * 1000) / 10,
    }))
    .sort((a, b) => b.bytes - a.bytes)
    .slice(0, 8);

  const frontend = new Set<string>();
  const backend = new Set<string>();
  const databases = new Set<string>();
  const devops = new Set<string>();
  const mobileAndGame = new Set<string>();
  const aiMl = new Set<string>();

  const hasFile = (name: string) => files.some((f) => f === name || f.endsWith(`/${name}`));
  const readSafe = (rel: string) => {
    try {
      return fs.readFileSync(path.join(rootDir, rel), 'utf8');
    } catch {
      return '';
    }
  };

  if (hasFile('package.json')) {
    const pkgPath = files.find((f) => f === 'package.json') || 'package.json';
    const pkgText = readSafe(pkgPath).toLowerCase();
    if (pkgText.includes('"react"')) frontend.add('React');
    if (pkgText.includes('"next"')) frontend.add('Next.js');
    if (pkgText.includes('"vue"')) frontend.add('Vue');
    if (pkgText.includes('"@angular/core"')) frontend.add('Angular');
    if (pkgText.includes('"svelte"')) frontend.add('Svelte');
    if (pkgText.includes('"tailwindcss"')) frontend.add('Tailwind CSS');
    if (pkgText.includes('"express"')) backend.add('Node.js / Express');
    if (pkgText.includes('"@nestjs/core"')) backend.add('NestJS');
    if (pkgText.includes('"fastify"')) backend.add('Fastify');
    if (pkgText.includes('"mongoose"') || pkgText.includes('"mongodb"')) databases.add('MongoDB');
    if (pkgText.includes('"pg"') || pkgText.includes('"prisma"')) databases.add('PostgreSQL');
    if (pkgText.includes('"mysql')) databases.add('MySQL');
    if (pkgText.includes('"sqlite')) databases.add('SQLite');
    if (pkgText.includes('"redis"') || pkgText.includes('"ioredis"')) databases.add('Redis');
    if (pkgText.includes('"react-native"')) mobileAndGame.add('React Native');
  }

  const pyManifest = files.find((f) => f === 'requirements.txt' || f === 'pyproject.toml');
  if (pyManifest) {
    const pyText = readSafe(pyManifest).toLowerCase();
    if (pyText.includes('django')) backend.add('Django');
    if (pyText.includes('flask')) backend.add('Flask');
    if (pyText.includes('fastapi')) backend.add('FastAPI');
    if (pyText.includes('pytorch') || pyText.includes('torch')) aiMl.add('PyTorch');
    if (pyText.includes('tensorflow')) aiMl.add('TensorFlow');
    if (pyText.includes('scikit-learn')) aiMl.add('Scikit-Learn');
    if (pyText.includes('langchain')) aiMl.add('LangChain');
    if (pyText.includes('streamlit')) aiMl.add('Streamlit');
    if (pyText.includes('chromadb')) databases.add('Chroma');
    if (pyText.includes('pinecone')) databases.add('Pinecone');
  }

  if (hasFile('go.mod')) {
    const goText = readSafe('go.mod').toLowerCase();
    backend.add('Go');
    if (goText.includes('gin-gonic')) backend.add('Gin');
    if (goText.includes('gofiber')) backend.add('Fiber');
  }

  if (hasFile('pom.xml') || hasFile('build.gradle')) backend.add('Java / Spring Boot');
  if (hasFile('Gemfile')) backend.add('Ruby on Rails');
  if (hasFile('composer.json')) backend.add('PHP / Laravel');
  if (files.some((f) => f.endsWith('.csproj'))) backend.add('C# / ASP.NET Core');
  if (hasFile('pubspec.yaml')) mobileAndGame.add('Flutter (Dart)');
  if (files.some((f) => f.endsWith('.swift'))) mobileAndGame.add('Swift (iOS)');
  if (files.some((f) => f.endsWith('.gd'))) mobileAndGame.add('Godot (GDScript)');

  if (hasFile('Dockerfile') || files.some((f) => f.includes('docker-compose'))) devops.add('Docker');
  if (files.some((f) => f.startsWith('.github/workflows/'))) devops.add('GitHub Actions');
  if (files.some((f) => f.endsWith('.tf'))) devops.add('Terraform');
  if (hasFile('Jenkinsfile')) devops.add('Jenkins');

  const stacks: StackInfo[] = [];
  if (frontend.size) stacks.push({ category: 'Web Frontend', items: Array.from(frontend) });
  if (backend.size) stacks.push({ category: 'Web Backend', items: Array.from(backend) });
  if (databases.size) stacks.push({ category: 'Database', items: Array.from(databases) });
  if (aiMl.size) stacks.push({ category: 'AI / ML / Data', items: Array.from(aiMl) });
  if (mobileAndGame.size) stacks.push({ category: 'Mobile & Game', items: Array.from(mobileAndGame) });
  if (devops.size) stacks.push({ category: 'DevOps / Cloud', items: Array.from(devops) });

  if (stacks.length === 0 && languages.length > 0) {
    stacks.push({ category: 'Detected Languages', items: languages.map((l) => l.name) });
  }

  return { languages, stacks };
}
