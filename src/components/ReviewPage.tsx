import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, GitBranch, Github } from 'lucide-react';
import { AsciiHorizon } from './AsciiHorizon';
import { CloneLoadingView } from './CloneLoadingView';

interface ReviewPageProps {
  isScanning: boolean;
  scanError?: string | null;
  githubToken?: string;
  onStartScan: (repoInput: string, branch: string) => void;
}

export const ReviewPage: React.FC<ReviewPageProps> = ({ isScanning, scanError, githubToken, onStartScan }) => {
  const [repoInput, setRepoInput] = useState('');
  const [branch, setBranch] = useState('main');
  const formRef = useRef<HTMLFormElement>(null);
  const [myRepos, setMyRepos] = useState<{ full_name: string; default_branch: string }[]>([]);

  useEffect(() => {
    if (!githubToken) return;
    fetch('https://api.github.com/user/repos?sort=updated&per_page=20', {
      headers: { Authorization: `Bearer ${githubToken}` },
    })
      .then((r) => (r.ok ? r.json() : []))
      .then((list) => {
        if (Array.isArray(list)) setMyRepos(list);
      })
      .catch(() => {});
  }, [githubToken]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!repoInput.trim() || isScanning) return;
    onStartScan(repoInput.trim(), branch.trim() || 'main');
  };

  const handleCardMouseMove = (e: React.MouseEvent<HTMLFormElement>) => {
    const el = formRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 100;
    const y = ((e.clientY - rect.top) / rect.height) * 100;
    el.style.background = `radial-gradient(360px circle at ${x}% ${y}%, rgba(20, 184, 166, 0.14), rgba(14, 19, 21, 0.95) 60%)`;
  };

  const handleCardMouseLeave = () => {
    if (formRef.current) formRef.current.style.background = '';
  };

  if (isScanning) {
    return (
      <div className="animate-page-enter relative flex flex-1 flex-col overflow-hidden bg-[#09090b]">
        {/* ASCII fills the full background */}
        <AsciiHorizon />
        {/* Loading card sits on top, fully opaque, z-indexed above canvas */}
        <div className="relative z-10 flex flex-1 items-center justify-center p-6">
          <CloneLoadingView repoInput={repoInput} branch={branch} />
        </div>
      </div>
    );
  }

  return (
    <div className="relative flex flex-1 flex-col items-center justify-center overflow-hidden bg-[#09090b] px-6 pb-28">
      <div className="relative z-10 w-full max-w-2xl space-y-8">
        <div className="text-center space-y-2">
          <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-zinc-100">
            Review a Repository
          </h1>
          <p className="text-sm text-zinc-400">
            Ingest any public GitHub repository, normalize findings to SARIF, and remediate with the Fix Agent.
          </p>
        </div>

        {/* Clone & Review Card */}
        <form
          ref={formRef}
          onSubmit={handleSubmit}
          onMouseMove={handleCardMouseMove}
          onMouseLeave={handleCardMouseLeave}
          className="rounded-2xl border border-zinc-800/90 bg-[#0d1214]/95 p-6 shadow-2xl shadow-black/60 space-y-4 transition-colors duration-200 hover:border-teal-500/35"
        >
          <div className="flex items-center justify-between">
            <label className="flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-zinc-300">
              <Github className="h-4 w-4 text-teal-400" />
              Clone &amp; Review a GitHub Repo
            </label>
            <span className="text-[11px] font-mono text-zinc-500">SARIF 2.1.0</span>
          </div>

          {myRepos.length > 0 && (
            <select
              value=""
              onChange={(e) => {
                const chosen = myRepos.find((r) => r.full_name === e.target.value);
                if (chosen) {
                  setRepoInput(chosen.full_name);
                  setBranch(chosen.default_branch || 'main');
                }
              }}
              className="w-full rounded-xl border border-zinc-800 bg-zinc-950/90 px-4 py-2.5 text-xs font-mono text-zinc-300 focus:border-teal-500/60 focus:outline-none"
            >
              <option value="" disabled>
                Pick one of your GitHub repositories...
              </option>
              {myRepos.map((r) => (
                <option key={r.full_name} value={r.full_name}>
                  {r.full_name} ({r.default_branch})
                </option>
              ))}
            </select>
          )}

          <div className="flex flex-col sm:flex-row gap-2.5">
            <input
              type="text"
              value={repoInput}
              onChange={(e) => setRepoInput(e.target.value)}
              placeholder="https://github.com/expressjs/express or owner/repo"
              className="flex-1 rounded-xl border border-zinc-800 bg-zinc-950/90 px-4 py-3 text-sm font-mono text-zinc-100 placeholder:text-zinc-600 focus:border-teal-500/60 focus:outline-none focus:ring-1 focus:ring-teal-500/30 transition"
              required
            />

            <div className="relative sm:w-32">
              <GitBranch className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-zinc-500" />
              <input
                type="text"
                value={branch}
                onChange={(e) => setBranch(e.target.value)}
                placeholder="branch"
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950/90 py-3 pl-9 pr-3 text-sm font-mono text-zinc-200 placeholder:text-zinc-600 focus:border-teal-500/60 focus:outline-none transition"
              />
            </div>

            <button
              type="submit"
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-teal-600 px-5 py-3 text-sm font-medium text-white shadow-lg shadow-teal-600/25 hover:bg-teal-500 active:scale-[0.99] transition shrink-0 cursor-pointer"
            >
              Clone &amp; Analyse
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>

          <div className="flex items-center justify-between pt-1">
            <span className="text-xs text-zinc-500">* Supports public & private GitHub repositories</span>
          </div>

          {scanError && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-300">
              {scanError}
            </div>
          )}
        </form>
      </div>

      <AsciiHorizon />
    </div>
  );
};
