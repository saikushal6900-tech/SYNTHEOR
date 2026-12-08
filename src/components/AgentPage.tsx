import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  FileCode2,
  GitBranch,
  GitPullRequest,
  History,
  Plus,
  Send,
  ShieldAlert,
  Sparkles,
  Undo2,
  User,
} from 'lucide-react';
import type { AgentMessage, Finding, ScanSession } from '../types';
import { MatrixRainBackground } from './MatrixRainBackground';
import { EmberBackground } from './EmberBackground';

interface AgentPageProps {
  session: ScanSession | null;
  sessions: ScanSession[];
  initialFinding: Finding | null;
  autoApproveLowRisk: boolean;
  githubToken: string;
  userName: string;
  messages: AgentMessage[];
  onMessagesChange: (updater: AgentMessage[] | ((prev: AgentMessage[]) => AgentMessage[])) => void;
  onNewChat: () => void;
  onSelectSession: (session: ScanSession) => void;
  onSessionUpdate: (next: ScanSession) => void;
  onBackToReport: () => void;
}

const QUICK_PROMPTS = [
  'Explain the errors',
  'Fix only XSS issue',
  'Rewrite the function securely',
  'Undo the last change',
  'Push fix to GitHub',
];

const STANDALONE_PROMPTS = [
  'How do I prevent SQL injection in Express?',
  'Fix dangerouslySetInnerHTML XSS vulnerability',
  'How to rotate & secure leaked AWS keys?',
];

function FormattedContent({ text }: { text: string }) {
  const parts = text.split(/(```[\s\S]*?```)/g);
  return (
    <div className="space-y-2 whitespace-pre-wrap">
      {parts.map((part, idx) => {
        if (part.startsWith("```") && part.endsWith("```")) {
          const inner = part.slice(3, -3).replace(/^\w+\n/, "");
          return (
            <div key={idx} className="relative rounded-xl border border-zinc-800 bg-[#09090b] overflow-hidden">
              <button
                type="button"
                onClick={() => navigator.clipboard?.writeText(inner)}
                className="absolute right-2 top-2 rounded-md border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-[10px] font-mono text-zinc-300 hover:bg-zinc-800 cursor-pointer"
              >
                Copy
              </button>
              <pre className="overflow-x-auto p-3 pr-14 font-mono text-[11px] leading-5 text-emerald-300">
                {inner}
              </pre>
            </div>
          );
        }
        const segments = part.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
        return (
          <span key={idx}>
            {segments.map((seg, j) => {
              if (seg.startsWith("**") && seg.endsWith("**")) {
                return <strong key={j} className="font-semibold text-white">{seg.slice(2, -2)}</strong>;
              }
              if (seg.startsWith("`") && seg.endsWith("`")) {
                return <code key={j} className="rounded bg-zinc-900 px-1 py-0.5 font-mono text-[11px] text-teal-300">{seg.slice(1, -1)}</code>;
              }
              return <React.Fragment key={j}>{seg}</React.Fragment>;
            })}
          </span>
        );
      })}
    </div>
  );
}

function getTimeGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Morning';
  if (hour < 17) return 'Afternoon';
  return 'Evening';
}

export const AgentPage: React.FC<AgentPageProps> = ({
  session,
  sessions,
  initialFinding,
  autoApproveLowRisk,
  githubToken,
  userName,
  messages,
  onMessagesChange,
  onNewChat,
  onSelectSession,
  onSessionUpdate,
  onBackToReport,
}) => {
  const [selectedFindingId, setSelectedFindingId] = useState<string | undefined>(
    initialFinding?.id ?? session?.findings.find((f) => !f.fixed)?.id
  );
  const setMessages = onMessagesChange;
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [agentMode, setAgentMode] = useState<'chat' | 'fix'>('fix');
  const [provider, setProvider] = useState<'auto' | 'gemini' | 'groq' | 'openrouter'>('auto');
  const [showRepoMenu, setShowRepoMenu] = useState(false);
  const [rightTab, setRightTab] = useState<'findings' | 'file' | 'audit'>('findings');
  const [fileContent, setFileContent] = useState<string>('');
  const chatEndRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  const selectedFinding = session?.findings.find((f) => f.id === selectedFindingId);

  // Auto-trigger initial prompt when arriving from a [Fix] button
  useEffect(() => {
    if (initialFinding && session) {
      setSelectedFindingId(initialFinding.id);
      const introPrompt = `Fix ${initialFinding.title} in ${initialFinding.file}:${initialFinding.line}`;
      sendPrompt(introPrompt, initialFinding.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialFinding?.id, session?.id]);

  // Load selected file preview when switching to File tab
  useEffect(() => {
    if (!session) return;
    const targetFile = selectedFinding?.file || session.fileTree[0];
    if (!targetFile) return;
    fetch(`/api/sessions/${session.id}/file?path=${encodeURIComponent(targetFile)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.content !== undefined) setFileContent(data.content);
      })
      .catch(() => {});
  }, [session?.id, selectedFinding?.file, session?.fileTree, session?.auditLog.length]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  async function sendPrompt(promptText: string, overrideFindingId?: string) {
    const trimmed = promptText.trim();
    if (!trimmed || busy) return;
    if (trimmed === '/clear') {
      setInput('');
      onNewChat();
      return;
    }

    const userMsg: AgentMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: trimmed,
      timestamp: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setBusy(true);

    try {
      if (session) {
        const res = await fetch(`/api/sessions/${session.id}/agent/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            prompt: trimmed,
            selectedFindingId: overrideFindingId ?? selectedFindingId,
            autoApproveLowRisk,
            mode: overrideFindingId ? 'fix' : agentMode,
            preferredProvider: provider === 'auto' ? undefined : provider,
            history: messages.slice(-10).map((m) => ({ role: m.role, content: m.content })),
          }),
        });
        const data = await res.json();
        if (data.session) onSessionUpdate(data.session);
        if (data.reply) setMessages((prev) => [...prev, data.reply]);
      } else {
        const ctrl = new AbortController();
        abortRef.current = ctrl;
        const streamId = `a-${Date.now()}`;
        setMessages((prev) => [...prev, { id: streamId, role: 'assistant', content: '', timestamp: new Date().toISOString() }]);
        const res = await fetch('/api/agent/stream', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: ctrl.signal,
          body: JSON.stringify({ prompt: trimmed, preferredProvider: provider === 'auto' ? undefined : provider }),
        });
        const reader = res.body?.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        while (reader) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n\n');
          buffer = lines.pop() || '';
          for (const line of lines) {
            if (!line.startsWith('data: ')) continue;
            try {
              const evt = JSON.parse(line.slice(6)) as { token?: string; error?: string };
              if (evt.token) {
                setMessages((prev) => prev.map((m) => (m.id === streamId ? { ...m, content: m.content + evt.token } : m)));
              } else if (evt.error) {
                setMessages((prev) => prev.map((m) => (m.id === streamId ? { ...m, content: `⚠️ ${evt.error}` } : m)));
              }
            } catch {}
          }
        }
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleApproveDiff(msgId: string, diff: NonNullable<AgentMessage['diff']>) {
    if (!session) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/sessions/${session.id}/agent/apply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          file: diff.file,
          before: diff.before,
          after: diff.after,
          findingId: diff.findingId,
          githubToken,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        onSessionUpdate(data.session);
        setMessages((prev) =>
          prev.map((m) =>
            m.id === msgId && m.diff
              ? {
                  ...m,
                  requiresApproval: false,
                  diff: { ...m.diff, applied: true, verified: true },
                }
              : m
          )
        );
        setMessages((prev) => [
          ...prev,
          {
            id: `sys-${Date.now()}`,
            role: 'assistant',
            timestamp: new Date().toISOString(),
            content: `✅ Patch applied in isolated sandbox for \`${diff.file}\` and verified via rescan. Remaining active findings: **${data.rescan.findingsCount}**.`,
            steps: [
              { label: `Apply patch to ${diff.file}`, status: 'done' },
              { label: 'Run tests & rescan', status: 'done' },
            ],
          },
        ]);
      } else {
        setMessages((prev) => [
          ...prev,
          {
            id: `err-${Date.now()}`,
            role: 'assistant',
            timestamp: new Date().toISOString(),
            content: `⚠️ Could not apply patch: ${data.error}`,
          },
        ]);
      }
    } finally {
      setBusy(false);
    }
  }

  async function handlePushPR(msgId: string) {
    if (!session) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/sessions/${session.id}/agent/push-pr`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          githubToken,
          branchName: session.branch || 'main',
        }),
      });
      const data = await res.json();
      if (data.session) onSessionUpdate(data.session);
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msgId && m.diff
            ? { ...m, diff: { ...m.diff, prUrl: data.pushed ? 'pushed' : data.prUrl } }
            : m
        )
      );
      setMessages((prev) => [
        ...prev,
        {
          id: `pr-${Date.now()}`,
          role: 'assistant',
          timestamp: new Date().toISOString(),
          content: res.ok ? (data.message || `✅ Opened PR on \`${data.branch}\``) : `⚠️ ${data.error || 'Could not push PR'}`,
        },
      ]);
    } finally {
      setBusy(false);
    }
  }

  async function handleUndo() {
    if (!session) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/sessions/${session.id}/agent/undo`, { method: 'POST' });
      const data = await res.json();
      if (data.session) onSessionUpdate(data.session);
      setMessages((prev) => [
        ...prev,
        {
          id: `undo-${Date.now()}`,
          role: 'assistant',
          timestamp: new Date().toISOString(),
          content: data.ok ? `↩️ ${data.message}` : `⚠️ ${data.message}`,
        },
      ]);
    } finally {
      setBusy(false);
    }
  }

  // Landing view when no messages yet (Landscape background + centered prompt card)
  if (messages.length === 0 && !initialFinding) {
    return (
      <div className="relative flex flex-1 flex-col items-center justify-center overflow-hidden bg-[#070a0b] px-6">
        <MatrixRainBackground />

        <div className="relative z-10 w-full max-w-2xl space-y-6">
          {/* Clean high-contrast Greeting Header (no box) */}
          <div className="flex items-center justify-center gap-3 text-center">
            <Sparkles className="h-7 w-7 text-teal-300 drop-shadow-[0_0_14px_rgba(45,212,191,0.9)]" />
            <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-white [text-shadow:0_2px_18px_rgba(0,0,0,0.95),0_0_32px_rgba(0,0,0,0.9)]">
              {getTimeGreeting()}, {userName || 'Developer'}
            </h1>
          </div>

          {session && (
            <div className="flex justify-center">
              <div className="inline-flex items-center gap-2 rounded-full border border-teal-400/30 bg-[#0c1315]/90 px-3.5 py-1 text-xs font-mono text-teal-300">
                <GitBranch className="h-3.5 w-3.5" />
                <span>{session.repoName}</span>
                <span className="text-zinc-500">·</span>
                <span className="text-zinc-400">
                  {session.findings.filter((f) => !f.fixed).length} active findings
                </span>
              </div>
            </div>
          )}

          {/* Centered Prompt Box */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendPrompt(input);
            }}
            className="rounded-2xl border border-zinc-700/80 bg-[#0d1416]/95 p-4 shadow-2xl shadow-black/80 space-y-3 transition-colors focus-within:border-teal-400/50"
          >
            <textarea
              rows={2}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  sendPrompt(input);
                }
              }}
              placeholder="How can I help you today?"
              className="w-full resize-none bg-transparent px-1 py-1 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
            />

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="relative flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowRepoMenu((v) => !v)}
                  title="Attach scanned repository"
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900/90 text-zinc-400 hover:border-teal-400/40 hover:text-zinc-200 transition cursor-pointer"
                >
                  <Plus className="h-4 w-4" />
                </button>

                {showRepoMenu && (
                  <div className="absolute bottom-10 left-0 z-20 w-64 rounded-xl border border-zinc-800 bg-[#111114] p-2 shadow-2xl">
                    <div className="px-2 py-1 text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                      Attach Scanned Repo
                    </div>
                    {sessions.length === 0 ? (
                      <div className="px-2 py-2 text-xs text-zinc-500">
                        No scanned repos yet. Run a Repo Review first.
                      </div>
                    ) : (
                      sessions.map((s) => (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => {
                            onSelectSession(s);
                            setShowRepoMenu(false);
                          }}
                          className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-xs text-zinc-300 hover:bg-zinc-800 transition cursor-pointer"
                        >
                          <span className="truncate font-mono">{s.repoName}</span>
                          <span className="ml-2 text-[10px] text-teal-300">
                            {s.findings.filter((f) => !f.fixed).length}
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                )}

                <div className="inline-flex rounded-lg border border-zinc-800 bg-zinc-950/90 p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setAgentMode('chat')}
                    className={`rounded-md px-3 py-1 font-medium transition cursor-pointer ${
                      agentMode === 'chat'
                        ? 'bg-zinc-800 text-zinc-100'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    Chat
                  </button>
                  <button
                    type="button"
                    onClick={() => setAgentMode('fix')}
                    className={`rounded-md px-3 py-1 font-medium transition cursor-pointer ${
                      agentMode === 'fix'
                        ? 'bg-teal-500/25 text-cyan-200 border border-teal-400/30'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    Fix Agent
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-2.5">
                <select
                  aria-label="Select LLM provider"
                  value={provider}
                  onChange={(e) => setProvider(e.target.value as typeof provider)}
                  className="rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-1 font-mono text-[11px] text-zinc-300 focus:border-teal-500/50 focus:outline-none"
                >
                  <option value="auto">Auto (Free Fallback)</option>
                  <option value="gemini">Gemini</option>
                  <option value="groq">Groq</option>
                  <option value="openrouter">OpenRouter</option>
                </select>
                <button
                  type="submit"
                  disabled={busy || !input.trim()}
                  className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-r from-teal-500 to-cyan-500 text-zinc-950 shadow-md shadow-teal-600/30 hover:brightness-110 disabled:opacity-35 transition cursor-pointer"
                  aria-label="Send prompt"
                >
                  <ArrowUp className="h-4 w-4 stroke-[2.5]" />
                </button>
              </div>
            </div>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-1 overflow-hidden bg-[#09090b]">
      {/* Left/Center Chat Column */}
      <div className="relative flex flex-1 flex-col min-w-0 overflow-hidden border-r border-zinc-800/80">
        <EmberBackground />
        {/* Top Bar */}
        <header className="relative z-10 flex items-center justify-between border-b border-zinc-800/80 bg-[#0d0d10]/90 px-5 py-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-teal-500/20 border border-teal-500/40">
              <Bot className="h-4 w-4 text-teal-400" />
            </div>
            <div>
              <div className="text-xs font-semibold text-zinc-100">
                SYNTEHOR Fix Agent
              </div>
              <div className="font-mono text-[11px] text-zinc-500">
                {session
                  ? `${session.repoName} · Sandbox Active · Code-Only Guardrail`
                  : 'Standalone Mode · Code-Only Guardrail'}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={onNewChat}
              className="rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800 transition cursor-pointer"
            >
              New Chat
            </button>
            {session && (
              <>
                <button
                  onClick={handleUndo}
                  disabled={busy}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800 transition cursor-pointer"
                >
                  <Undo2 className="h-3.5 w-3.5" />
                  Undo
                </button>
                <button
                  onClick={onBackToReport}
                  className="rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800 transition cursor-pointer"
                >
                  Back to Report
                </button>
              </>
            )}
          </div>
        </header>

        {/* Messages */}
        <div className="relative z-10 flex-1 overflow-y-auto p-5 space-y-4">
          {messages.map((m, msgIdx) => (
            <div
              key={m.id}
              className={`flex gap-3 ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              {m.role !== 'user' && (
                <div className="mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-teal-500/20 border border-teal-500/30">
                  <Bot className="h-4 w-4 text-teal-400" />
                </div>
              )}

              <div
                className={`max-w-2xl rounded-2xl px-4 py-3 text-xs leading-relaxed space-y-2.5 ${
                  m.role === 'user'
                    ? 'bg-teal-500/15 border border-teal-500/30 text-zinc-100'
                    : 'bg-[#0d1315] border border-zinc-800/90 text-zinc-200'
                }`}
              >
                {m.steps && m.steps.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pb-1">
                    {m.steps.map((st, idx) => (
                      <span
                        key={idx}
                        className="inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-950 px-2 py-0.5 font-mono text-[10px] text-zinc-400"
                      >
                        <CheckCircle2
                          className={`h-3 w-3 ${
                            st.status === 'done' ? 'text-emerald-400' : 'text-amber-400'
                          }`}
                        />
                        {st.label}
                      </span>
                    ))}
                  </div>
                )}

                <FormattedContent text={m.content} />
                {m.role === 'user' && !busy && (
                  <button
                    type="button"
                    onClick={() => {
                      setInput(m.content);
                      setMessages((prev) => prev.slice(0, msgIdx));
                    }}
                    className="inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-950 px-2 py-0.5 text-[10px] font-mono text-zinc-400 hover:text-zinc-200 transition cursor-pointer"
                  >
                    Edit
                  </button>
                )}
                {m.role === 'assistant' && !busy && !m.diff && msgIdx === messages.length - 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      const prevUser = [...messages].reverse().find((x) => x.role === 'user');
                      if (prevUser) {
                        setMessages((prev) => prev.slice(0, -1));
                        sendPrompt(prevUser.content);
                      }
                    }}
                    className="inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1 text-[10px] font-mono text-zinc-400 hover:text-zinc-200 hover:border-zinc-700 transition cursor-pointer"
                  >
                    ↻ Regenerate
                  </button>
                )}

                {m.diff && (
                  <div className="rounded-xl border border-zinc-800 bg-[#09090b] overflow-hidden">
                    <div className="flex items-center justify-between border-b border-zinc-800 px-3 py-1.5 font-mono text-[11px] text-zinc-400">
                      <span>{m.diff.file}</span>
                      {m.diff.applied ? (
                        <span className="text-emerald-400">Applied &amp; Verified</span>
                      ) : (
                        <span className="text-amber-400">Pending Approval</span>
                      )}
                    </div>
                    <pre className="overflow-x-auto p-3 font-mono text-[11px] leading-5 text-zinc-300">
                      {m.diff.unified.split('\n').map((line, i) => (
                        <div
                          key={i}
                          className={
                            line.startsWith('+')
                              ? 'bg-emerald-500/10 text-emerald-300'
                              : line.startsWith('-')
                              ? 'bg-rose-500/10 text-rose-300'
                              : 'text-zinc-500'
                          }
                        >
                          {line}
                        </div>
                      ))}
                    </pre>

                    <div className="flex flex-wrap items-center justify-end gap-2 border-t border-zinc-800 bg-zinc-950/70 px-3 py-2">
                      {!m.diff.applied && m.requiresApproval && (
                        <button
                          onClick={() => handleApproveDiff(m.id, m.diff!)}
                          disabled={busy}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-500 transition cursor-pointer"
                        >
                          <Check className="h-3.5 w-3.5" />
                          Approve &amp; Apply in Sandbox
                        </button>
                      )}
                      {m.diff.applied && !m.diff.prUrl && (
                        <button
                          onClick={() => handlePushPR(m.id)}
                          disabled={busy}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-500 transition cursor-pointer"
                        >
                          <GitPullRequest className="h-3.5 w-3.5" />
                          Create Fix Branch &amp; Open PR
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {m.role === 'user' && (
                <div className="mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-zinc-800 border border-zinc-700">
                  <User className="h-4 w-4 text-zinc-300" />
                </div>
              )}
            </div>
          ))}
          {busy && (
            <div className="flex gap-3 justify-start">
              <div className="mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-teal-500/20 border border-teal-500/30">
                <Bot className="h-4 w-4 text-teal-400 animate-pulse" />
              </div>
              <div className="rounded-2xl bg-[#0d1315] border border-zinc-800/90 px-4 py-3 text-xs text-zinc-400 flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-teal-400 animate-ping" />
                SYNTEHOR is thinking...
              </div>
            </div>
          )}
          <div ref={chatEndRef} />
        </div>

        {/* Quick Prompts + Input */}
        <div className="relative z-10 border-t border-zinc-800/80 bg-[#0d0d10]/90 p-4 space-y-2.5">
          <div className="flex flex-wrap gap-1.5">
            {(session ? QUICK_PROMPTS : STANDALONE_PROMPTS).map((qp) => (
              <button
                key={qp}
                onClick={() => sendPrompt(qp)}
                disabled={busy}
                className="rounded-full border border-zinc-800 bg-zinc-900/80 px-3 py-1 text-[11px] text-zinc-300 hover:border-teal-500/40 hover:text-white transition cursor-pointer"
              >
                {qp}
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendPrompt(input);
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about errors, request a fix, or push a PR (code-related only)..."
              className="flex-1 rounded-xl border border-zinc-800 bg-zinc-950 px-4 py-2.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-teal-500/50 focus:outline-none"
            />
            {busy ? (
              <button
                type="button"
                onClick={() => abortRef.current?.abort()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/15 px-4 py-2.5 text-xs font-medium text-rose-300 hover:bg-rose-500/25 transition cursor-pointer"
              >
                Stop
              </button>
            ) : (
              <button
                type="submit"
                disabled={!input.trim()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-teal-500 px-4 py-2.5 text-xs font-medium text-zinc-950 hover:bg-teal-400 disabled:opacity-40 transition cursor-pointer"
              >
                <Send className="h-3.5 w-3.5" />
                Send
              </button>
            )}
          </form>
        </div>
      </div>

      {/* Right Context Panel: Findings / File / Audit Log (shown when a repo session is attached) */}
      {session && (
        <aside className="hidden lg:flex w-80 xl:w-96 flex-col bg-[#0d0d10]">
          <div className="grid grid-cols-3 border-b border-zinc-800/80 text-xs font-medium">
            <button
              onClick={() => setRightTab('findings')}
              className={`flex items-center justify-center gap-1.5 py-3 border-b-2 transition ${
                rightTab === 'findings'
                  ? 'border-teal-500 text-zinc-100'
                  : 'border-transparent text-zinc-500 hover:text-zinc-300'
              }`}
            >
              <ShieldAlert className="h-3.5 w-3.5" />
              Findings
            </button>
            <button
              onClick={() => setRightTab('file')}
              className={`flex items-center justify-center gap-1.5 py-3 border-b-2 transition ${
                rightTab === 'file'
                  ? 'border-teal-500 text-zinc-100'
                  : 'border-transparent text-zinc-500 hover:text-zinc-300'
              }`}
            >
              <FileCode2 className="h-3.5 w-3.5" />
              Sandbox File
            </button>
            <button
              onClick={() => setRightTab('audit')}
              className={`flex items-center justify-center gap-1.5 py-3 border-b-2 transition ${
                rightTab === 'audit'
                  ? 'border-teal-500 text-zinc-100'
                  : 'border-transparent text-zinc-500 hover:text-zinc-300'
              }`}
            >
              <History className="h-3.5 w-3.5" />
              Audit Log
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-2">
            {rightTab === 'findings' &&
              session.findings.map((f) => (
                <button
                  key={f.id}
                  onClick={() => setSelectedFindingId(f.id)}
                  className={`w-full rounded-xl border p-3 text-left text-xs transition ${
                    f.id === selectedFindingId
                      ? 'border-teal-500/50 bg-teal-500/10'
                      : 'border-zinc-800/80 bg-zinc-950/60 hover:border-zinc-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="font-mono text-[10px] uppercase text-teal-400">
                      {f.severity} · {f.ruleId}
                    </span>
                    {f.fixed && (
                      <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300">
                        FIXED
                      </span>
                    )}
                  </div>
                  <div className={`font-medium ${f.fixed ? 'line-through text-zinc-500' : 'text-zinc-200'}`}>
                    {f.title}
                  </div>
                  <div className="mt-1 font-mono text-[11px] text-sky-400/90 truncate">
                    {f.file}:{f.line}
                  </div>
                </button>
              ))}

            {rightTab === 'file' && (
              <div className="space-y-2">
                <div className="font-mono text-[11px] text-zinc-400 px-1">
                  {selectedFinding?.file || session.fileTree[0] || 'No file selected'}
                </div>
                <pre className="rounded-xl border border-zinc-800 bg-[#09090b] p-3 font-mono text-[11px] leading-5 text-zinc-300 overflow-x-auto">
                  {fileContent || '// Select a finding to inspect its sandbox file'}
                </pre>
              </div>
            )}

            {rightTab === 'audit' &&
              session.auditLog.map((entry) => (
                <div
                  key={entry.id}
                  className="rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-3 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between font-mono text-[10px] text-teal-400">
                    <span>{entry.action}</span>
                    <span className="text-zinc-500">
                      {new Date(entry.timestamp).toLocaleTimeString()}
                    </span>
                  </div>
                  <p className="text-zinc-300">{entry.detail}</p>
                </div>
              ))}
          </div>
        </aside>
      )}
    </div>
  );
};
