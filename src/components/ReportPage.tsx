import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  GitBranch,
  KeyRound,
  Package,
  Plus,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Wrench,
} from 'lucide-react';
import type { Finding, FindingCategory, ScanSession, Severity } from '../types';

interface ReportPageProps {
  session: ScanSession;
  onRescan: (branch: string) => Promise<void>;
  onFixFinding: (finding: Finding) => void;
  onFixAll: () => void;
  onOpenNewSession: () => void;
  onOpenAgent: () => void;
}

const CATEGORIES: Array<'All' | FindingCategory> = [
  'All',
  'Security',
  'Code error',
  'Dependencies',
  'Secrets',
];

const SEVERITY_BADGE: Record<Severity, string> = {
  critical: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
  high: 'bg-orange-500/20 text-orange-300 border-orange-500/40',
  medium: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
  low: 'bg-sky-500/20 text-sky-300 border-sky-500/40',
  info: 'bg-zinc-700/40 text-zinc-300 border-zinc-600/40',
};

const TYPE_ICON: Record<FindingCategory, React.ReactNode> = {
  Security: <ShieldAlert className="h-3.5 w-3.5 text-rose-400" />,
  'Code error': <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />,
  Dependencies: <Package className="h-3.5 w-3.5 text-sky-400" />,
  Secrets: <KeyRound className="h-3.5 w-3.5 text-purple-400" />,
};

export const ReportPage: React.FC<ReportPageProps> = ({
  session,
  onRescan,
  onFixFinding,
  onFixAll,
  onOpenNewSession,
  onOpenAgent,
}) => {
  const [selectedCategory, setSelectedCategory] = useState<'All' | FindingCategory>('All');
  const [branchInput, setBranchInput] = useState(session.branch);
  const [rescanning, setRescanning] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  useEffect(() => {
    setBranchInput(session.branch);
    setExpandedId(null);
  }, [session.id, session.branch]);

  const handleBranchChange = async (nextBranch: string) => {
    setBranchInput(nextBranch);
    setRescanning(true);
    try {
      await onRescan(nextBranch);
    } finally {
      setRescanning(false);
    }
  };

  const filteredFindings = session.findings.filter(
    (f) => selectedCategory === 'All' || f.category === selectedCategory
  );

  const activeCount = session.findings.filter((f) => !f.fixed).length;

  const handleRescanClick = async () => {
    setRescanning(true);
    try {
      await onRescan(branchInput);
    } finally {
      setRescanning(false);
    }
  };

  const handleDownloadReport = () => {
    const payload = JSON.stringify(session.sarif, null, 2);
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${session.repoName.replace('/', '_')}-${session.branch}.sarif.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex flex-1 flex-col overflow-hidden bg-[#09090b]">
      {/* Top Bar */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800/80 bg-[#0d0d10] px-6 py-3.5">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="font-mono text-base font-semibold text-zinc-100">
            {session.repoName}
          </h2>

          <div className="flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1">
            <GitBranch className="h-3.5 w-3.5 text-teal-400" />
            <select
              value={branchInput}
              onChange={(e) => handleBranchChange(e.target.value)}
              aria-label="Select branch"
              className="bg-transparent font-mono text-xs text-zinc-200 focus:outline-none cursor-pointer"
            >
              {session.availableBranches.map((b) => (
                <option key={b} value={b} className="bg-zinc-900 text-zinc-100">
                  {b}
                </option>
              ))}
            </select>
          </div>

          <span className="rounded-full border border-zinc-800 bg-zinc-900/80 px-2.5 py-0.5 font-mono text-[11px] text-zinc-400">
            {session.sourceMode === 'github' ? 'GitHub Live Clone' : 'Isolated Sandbox Snapshot'}
          </span>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            onClick={handleRescanClick}
            disabled={rescanning}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700/80 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-50 transition cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${rescanning ? 'animate-spin' : ''}`} />
            Rescan
          </button>

          <button
            onClick={onOpenAgent}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3.5 py-1.5 text-xs font-medium text-white shadow-sm shadow-teal-600/30 hover:bg-teal-500 transition cursor-pointer"
          >
            <Bot className="h-3.5 w-3.5" />
            Open Fix Agent
          </button>
        </div>
      </header>

      {/* Filter Tabs Row */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800/70 bg-[#0b0b0e] px-6 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-500 mr-1">
            type:
          </span>
          {CATEGORIES.map((cat) => {
            const count =
              cat === 'All'
                ? session.findings.length
                : session.findings.filter((f) => f.category === cat).length;
            const active = selectedCategory === cat;
            return (
              <button
                key={cat}
                onClick={() => setSelectedCategory(cat)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-medium transition cursor-pointer ${
                  active
                    ? 'bg-teal-600/20 text-teal-300 border border-teal-500/40'
                    : 'border border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {cat}
                <span className="rounded bg-zinc-950/80 px-1.5 py-0.2 font-mono text-[10px]">
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        <span className="font-mono text-xs text-zinc-400">
          <strong className="text-teal-400">{activeCount}</strong> active ·{' '}
          <strong className="text-emerald-400">
            {session.findings.length - activeCount}
          </strong>{' '}
          resolved
        </span>
      </div>

      {/* Main Scrollable Findings Area */}
      <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
        <div className="rounded-xl border border-zinc-800/90 bg-[#111114] overflow-hidden">
          <div className="grid grid-cols-12 gap-3 border-b border-zinc-800/80 bg-zinc-950/70 px-4 py-2.5 text-[11px] font-mono uppercase tracking-wider text-zinc-500">
            <div className="col-span-6">Finding</div>
            <div className="col-span-3">Location</div>
            <div className="col-span-2">Type</div>
            <div className="col-span-1 text-right">Action</div>
          </div>

          {filteredFindings.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <CheckCircle2 className="h-8 w-8 text-emerald-400 mb-2" />
              <p className="text-sm font-medium text-zinc-200">No findings in this category</p>
              <p className="text-xs text-zinc-500">Switch filters or run a rescan.</p>
            </div>
          ) : (
            <div className="divide-y divide-zinc-800/60">
              {filteredFindings.map((f) => {
                const isExpanded = expandedId === f.id;
                return (
                  <div key={f.id} className="transition hover:bg-zinc-900/40">
                    <div className="grid grid-cols-12 items-center gap-3 px-4 py-3 text-xs">
                      <div className="col-span-6 flex items-start gap-2.5 min-w-0">
                        <button
                          onClick={() => setExpandedId(isExpanded ? null : f.id)}
                          className="mt-0.5 text-zinc-500 hover:text-zinc-200"
                          aria-label="Toggle finding details"
                        >
                          {isExpanded ? (
                            <ChevronDown className="h-4 w-4" />
                          ) : (
                            <ChevronRight className="h-4 w-4" />
                          )}
                        </button>
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`rounded border px-1.5 py-0.5 font-mono text-[10px] uppercase ${
                                SEVERITY_BADGE[f.severity]
                              }`}
                            >
                              {f.severity}
                            </span>
                            <span
                              className={`font-medium truncate ${
                                f.fixed ? 'line-through text-zinc-500' : 'text-zinc-100'
                              }`}
                            >
                              {f.title}
                            </span>
                            {f.fixed && (
                              <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300">
                                FIXED
                              </span>
                            )}
                          </div>
                          <div className="font-mono text-[11px] text-zinc-500">
                            {f.ruleId} · {f.tool}
                          </div>
                        </div>
                      </div>

                      <div className="col-span-3 truncate font-mono text-[11px] text-sky-300/90">
                        {f.file}:{f.line}
                      </div>

                      <div className="col-span-2 flex items-center gap-1.5 text-zinc-300">
                        {TYPE_ICON[f.category]}
                        <span>{f.category}</span>
                      </div>

                      <div className="col-span-1 flex justify-end">
                        <button
                          onClick={() => onFixFinding(f)}
                          disabled={f.fixed}
                          className="inline-flex items-center gap-1 rounded-md border border-teal-500/40 bg-teal-600/15 px-2.5 py-1 font-mono text-[11px] font-medium text-teal-300 hover:bg-teal-600 hover:text-white disabled:opacity-30 disabled:pointer-events-none transition cursor-pointer"
                        >
                          <Wrench className="h-3 w-3" />
                          Fix
                        </button>
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="border-t border-zinc-800/50 bg-zinc-950/60 px-10 py-3 space-y-2 text-xs">
                        <p className="text-zinc-300">{f.plainExplanation}</p>
                        <p className="text-zinc-400">
                          <strong className="text-zinc-300">Exploitability:</strong>{' '}
                          {f.exploitability}
                        </p>
                        <pre className="overflow-x-auto rounded-lg border border-zinc-800 bg-[#09090b] p-2.5 font-mono text-[11px] text-rose-200/90">
                          {f.snippet}
                        </pre>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Bottom Action Bar & % Languages / Stacks */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 pt-1">
          <div className="lg:col-span-7 flex flex-col justify-between gap-3 rounded-xl border border-zinc-800/80 bg-[#111114] p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                onClick={handleDownloadReport}
                className="inline-flex items-center gap-2 rounded-lg border border-zinc-700 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800 transition cursor-pointer"
              >
                <Download className="h-3.5 w-3.5 text-sky-400" />
                Download the Report (SARIF)
              </button>

              <button
                onClick={onFixAll}
                disabled={activeCount === 0}
                className="inline-flex items-center gap-2 rounded-lg bg-teal-600 px-4 py-2 text-xs font-medium text-white hover:bg-teal-500 disabled:opacity-40 transition cursor-pointer"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Fix All ({activeCount})
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 border-t border-zinc-800/70 pt-3">
              <button
                onClick={onOpenNewSession}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs font-medium text-zinc-300 hover:border-zinc-700 hover:text-white transition cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                Open new session
              </button>
              <button
                onClick={onOpenAgent}
                className="inline-flex items-center gap-1.5 rounded-lg border border-teal-500/30 bg-teal-500/10 px-3 py-2 text-xs font-medium text-teal-300 hover:bg-teal-500/20 transition cursor-pointer"
              >
                <Bot className="h-3.5 w-3.5" />
                Code with agent
              </button>
            </div>
          </div>

          {/* % Languages Found in Repo */}
          <div className="lg:col-span-5 rounded-xl border border-zinc-800/80 bg-[#111114] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-zinc-200">
                % Languages found in repo
              </span>
              <span className="font-mono text-[11px] text-zinc-500">
                {session.fileTree.length} files
              </span>
            </div>

            <div className="flex h-2 w-full overflow-hidden rounded-full bg-zinc-900">
              {session.languages.map((lang) => (
                <div
                  key={lang.name}
                  style={{ width: `${lang.percentage}%`, backgroundColor: lang.color }}
                  title={`${lang.name}: ${lang.percentage}%`}
                />
              ))}
            </div>

            <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-[11px]">
              {session.languages.map((lang) => (
                <div key={lang.name} className="flex items-center gap-1.5 text-zinc-300">
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: lang.color }}
                  />
                  <span>{lang.name}</span>
                  <span className="font-mono text-zinc-500">{lang.percentage}%</span>
                </div>
              ))}
            </div>

            {session.stacks.length > 0 && (
              <div className="flex flex-wrap gap-1.5 border-t border-zinc-800/70 pt-2.5">
                {session.stacks.flatMap((s) => s.items).slice(0, 8).map((item) => (
                  <span
                    key={item}
                    className="rounded border border-zinc-800 bg-zinc-950 px-2 py-0.5 font-mono text-[10px] text-zinc-400"
                  >
                    {item}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
