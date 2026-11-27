import React, { useEffect, useState } from 'react';
import { Shield, Terminal } from 'lucide-react';

interface CloneLoadingViewProps {
  repoInput: string;
  branch: string;
}

const STAGES = [
  { pct: 18, label: 'Resolving GitHub repository & branch...', log: 'Probing source files directly from GitHub CDN...' },
  { pct: 40, label: 'Fetching public repository source', log: 'Cloning into isolated sandbox container...' },
  { pct: 64, label: 'Detecting stacks & manifest files...', log: 'Inspecting package.json, requirements.txt, Dockerfile, workflows...' },
  { pct: 85, label: 'Running SAST, SCA, Secrets & IaC analyzers...', log: 'Executing Semgrep, OSV-Scanner, Gitleaks, Trivy rules in parallel...' },
  { pct: 96, label: 'Normalizing findings to SARIF 2.1.0...', log: 'Deduplicating alerts & preparing interactive report...' },
];

export const CloneLoadingView: React.FC<CloneLoadingViewProps> = ({ repoInput, branch }) => {
  const [stageIdx, setStageIdx] = useState(0);

  useEffect(() => {
    const timers = STAGES.map((_, idx) =>
      window.setTimeout(() => setStageIdx(idx), idx * 450)
    );
    return () => timers.forEach(window.clearTimeout);
  }, []);

  const stage = STAGES[stageIdx];
  const displayRepo = repoInput.replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/, '') || 'saikushal6900-tech/stack-guardian';

  return (
    <div className="w-full max-w-3xl rounded-xl border border-zinc-700/90 bg-[#090d0f] overflow-hidden" style={{boxShadow: '0 0 60px rgba(20,184,166,0.18), 0 25px 50px rgba(0,0,0,0.95)'}}>
        {/* Top Header */}
        <div className="flex items-center justify-between border-b border-zinc-800/80 px-5 py-3 text-xs font-mono tracking-wider">
          <div className="flex items-center gap-2.5 text-zinc-200">
            <span className="h-2.5 w-2.5 rounded-full bg-teal-400 shadow-[0_0_8px_#2dd4bf]" />
            <span className="font-semibold">SYNTEHOR</span>
            <span className="text-zinc-500">/</span>
            <span className="text-zinc-400">SOURCE INTAKE</span>
          </div>
          <span className="text-teal-400/90 uppercase tracking-widest text-[11px]">LIVE CLONE</span>
        </div>

        {/* Command line + percentage */}
        <div className="flex items-center justify-between border-b border-zinc-800/60 bg-zinc-950/60 px-5 py-3.5 font-mono text-sm">
          <div className="flex items-center gap-2 truncate">
            <span className="text-teal-400 font-bold">$</span>
            <span className="text-zinc-300">git clone</span>
            <span className="text-cyan-400 truncate">{displayRepo}</span>
            {branch && <span className="text-zinc-500 text-xs">({branch})</span>}
          </div>
          <span className="text-teal-400 font-semibold tabular-nums">{stage.pct}%</span>
        </div>

        {/* Code stream box */}
        <div className="m-4 rounded-lg border border-zinc-800/80 bg-[#0b0a0d] overflow-hidden">
          <div className="flex items-center justify-between border-b border-zinc-800/70 px-4 py-2 text-[11px] font-mono text-zinc-400">
            <div className="flex items-center gap-2">
              <span className="flex gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-rose-500/80" />
                <span className="h-2.5 w-2.5 rounded-full bg-amber-500/80" />
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-500/80" />
              </span>
              <span className="ml-2 text-zinc-400">syntehor · clone stream</span>
            </div>
            <span className="text-emerald-400 tracking-wider">CONNECTED</span>
          </div>

          <div className="p-5 font-mono text-xs leading-6 text-zinc-400 space-y-0.5">
            <div><span className="text-zinc-600 mr-4">01</span><span className="text-teal-400">const</span> source = <span className="text-cyan-300">"GitHub repository"</span>;</div>
            <div><span className="text-zinc-600 mr-4">02</span><span className="text-teal-400">await</span> connect(source);</div>
            <div><span className="text-zinc-600 mr-4">03</span><span className="text-teal-400">for await</span> (<span className="text-teal-400">const</span> file <span className="text-teal-400">of</span> sourceStream) {'{'}</div>
            <div><span className="text-zinc-600 mr-4">04</span>  index(file.path); <span className="inline-block w-2 h-3.5 bg-cyan-400/70 align-middle animate-pulse ml-1" /></div>
            <div><span className="text-zinc-600 mr-4">05</span>  inspect(file.content);</div>
            <div><span className="text-zinc-600 mr-4">06</span>{'}'}</div>
            <div><span className="text-zinc-600 mr-4">07</span><span className="text-teal-400">return</span> <span className="text-cyan-300">securityReview</span>(source);</div>
          </div>

          <div className="flex items-center justify-between border-t border-zinc-800/70 bg-zinc-950/60 px-4 py-2 text-[11px] font-mono">
            <span className="text-zinc-400 flex items-center gap-2">
              <Terminal className="w-3.5 h-3.5 text-teal-400" />
              {stage.log}
            </span>
            <span className="text-teal-400 tabular-nums">{stage.pct}%</span>
          </div>
        </div>

        {/* Progress bar */}
        <div className="px-5 pb-4 space-y-2.5">
          <div className="h-1.5 w-full rounded-full bg-zinc-800 overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-teal-500 to-cyan-400 transition-all duration-500 ease-out"
              style={{ width: `${stage.pct}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-xs font-mono text-zinc-400">
            <span className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-emerald-400 animate-ping" />
              {stage.label}
            </span>
            <span className="flex items-center gap-1.5 text-zinc-500">
              <Shield className="w-3.5 h-3.5 text-teal-400" />
              SECURE INTAKE · {stage.pct}%
            </span>
          </div>
        </div>
      </div>
  );
};
