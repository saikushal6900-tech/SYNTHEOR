import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Bot,
  ChevronDown,
  Filter,
  GitBranch,
  HelpCircle,
  Info,
  LogOut,
  MessageSquare,
  MoreVertical,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type { AgentChatThread, ScanSession } from '../types';

export type PageView = 'review' | 'report' | 'agent';

interface SidebarProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  currentPage: PageView;
  canGoBack: boolean;
  onBack: () => void;
  onNewSession: () => void;
  onNewAgentChat: () => void;
  onNavigatePage: (page: PageView) => void;
  sessions: ScanSession[];
  activeSessionId: string | null;
  onSelectSession: (session: ScanSession) => void;
  onDeleteSession: (sessionId: string) => void;
  agentChats: AgentChatThread[];
  activeAgentChatId: string | null;
  onSelectAgentChat: (chat: AgentChatThread) => void;
  onDeleteAgentChat: (chatId: string) => void;
  githubRepos?: { full_name: string; default_branch: string; private: boolean; language: string | null }[];
  onSelectGithubRepo?: (fullName: string, branch: string) => void;
  userName: string;
  avatarUrl?: string;
  onOpenHelp: () => void;
  onOpenInfo: () => void;
  onOpenSettings: () => void;
  onLogout: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  collapsed,
  onToggleCollapse,
  currentPage,
  canGoBack,
  onBack,
  onNewSession,
  onNewAgentChat,
  onNavigatePage,
  sessions,
  activeSessionId,
  onSelectSession,
  onDeleteSession,
  agentChats,
  activeAgentChatId,
  onSelectAgentChat,
  onDeleteAgentChat,
  githubRepos = [],
  onSelectGithubRepo,
  userName,
  avatarUrl,
  onOpenHelp,
  onOpenInfo,
  onOpenSettings,
  onLogout,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [filterOnlyIssues, setFilterOnlyIssues] = useState(false);
  const [showReposTab, setShowReposTab] = useState(false);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  useEffect(() => {
    if (!openMenuId) return;
    const close = () => setOpenMenuId(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [openMenuId]);

  const isAgentMode = currentPage === 'agent';

  const filteredSessions = sessions.filter((s) => {
    const matchesSearch =
      !searchQuery.trim() ||
      s.repoName.toLowerCase().includes(searchQuery.toLowerCase()) ||
      s.branch.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesFilter = !filterOnlyIssues || s.findings.some((f) => !f.fixed);
    return matchesSearch && matchesFilter;
  });

  const filteredChats = agentChats.filter((c) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      c.title.toLowerCase().includes(q) ||
      (c.repoName && c.repoName.toLowerCase().includes(q))
    );
  });

  if (collapsed) {
    return (
      <aside className="flex w-14 flex-col items-center justify-between border-r border-zinc-800/80 bg-[#0d0d10] py-3 shrink-0">
        <div className="flex flex-col items-center gap-3">
          <button
            onClick={onToggleCollapse}
            title="Expand sidebar"
            className="rounded-lg p-2 text-zinc-400 hover:bg-zinc-800/70 hover:text-zinc-100 transition"
          >
            <PanelLeftOpen className="h-4 w-4" />
          </button>
          <button
            onClick={isAgentMode ? onNewAgentChat : onNewSession}
            title={isAgentMode ? 'New AI chat' : 'New repo scan'}
            className={`rounded-lg p-2 transition cursor-pointer ${
              isAgentMode
                ? 'bg-cyan-500/20 text-cyan-300 hover:bg-cyan-500/30'
                : 'bg-teal-600/20 text-teal-400 hover:bg-teal-600/30'
            }`}
          >
            <Plus className="h-4 w-4" />
          </button>
          <button
            onClick={() => onNavigatePage(activeSessionId ? 'report' : 'review')}
            title="Repo Review"
            className={`rounded-lg p-2 transition cursor-pointer ${
              currentPage === 'review' || currentPage === 'report'
                ? 'bg-zinc-800 text-teal-400'
                : 'text-zinc-400 hover:bg-zinc-800/70 hover:text-zinc-100'
            }`}
          >
            <GitBranch className="h-4 w-4" />
          </button>
          <button
            onClick={() => onNavigatePage('agent')}
            title="AI Agent"
            className={`rounded-lg p-2 transition cursor-pointer ${
              currentPage === 'agent'
                ? 'bg-cyan-500/20 text-cyan-300'
                : 'text-zinc-400 hover:bg-zinc-800/70 hover:text-zinc-100'
            }`}
          >
            <Bot className="h-4 w-4" />
          </button>
        </div>
        <div className="flex flex-col items-center gap-2">
          <button
            onClick={onOpenSettings}
            title="Settings"
            className="rounded-lg p-2 text-zinc-400 hover:bg-zinc-800/70 hover:text-zinc-100 transition"
          >
            <Settings className="h-4 w-4" />
          </button>
        </div>
      </aside>
    );
  }

  return (
    <aside className="flex w-64 flex-col border-r border-zinc-800/80 bg-[#0d0d10] shrink-0 select-none">
      {/* Top Toolbar */}
      <div className="flex items-center justify-between border-b border-zinc-800/70 px-3 py-3">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-md bg-teal-600/15 border border-teal-500/30">
            <ShieldCheck className="h-4 w-4 text-teal-400" />
          </div>
          <span className="font-mono text-xs font-semibold tracking-wider text-zinc-100">
            SYNTEHOR
          </span>
        </div>

        <div className="flex items-center gap-1">
          <button
            onClick={onBack}
            disabled={!canGoBack}
            title="Go back"
            className="rounded-md p-1.5 text-zinc-400 hover:bg-zinc-800/80 hover:text-zinc-100 disabled:opacity-30 disabled:pointer-events-none transition"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <button
            onClick={onToggleCollapse}
            title="Collapse sidebar"
            className="rounded-md p-1.5 text-zinc-400 hover:bg-zinc-800/80 hover:text-zinc-100 transition"
          >
            <PanelLeftClose className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Always-visible Mode Switcher: Repo Review vs AI Agent */}
      <div className="grid grid-cols-3 gap-1 border-b border-zinc-800/70 p-2">
        <button
          onClick={() => { setShowReposTab(false); onNavigatePage(activeSessionId ? 'report' : 'review'); }}
          className={`flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-medium transition cursor-pointer ${
            currentPage === 'review' || currentPage === 'report'
              ? 'bg-zinc-800/95 text-white border border-zinc-700 shadow-sm'
              : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900 border border-transparent'
          }`}
        >
          <GitBranch className="h-3.5 w-3.5 text-teal-400" />
          Review
        </button>
        <button
          onClick={() => setShowReposTab(true)}
          className={`flex items-center justify-center gap-1 rounded-lg px-2 py-2 text-xs font-medium transition cursor-pointer ${
            showReposTab
              ? 'bg-teal-500/20 text-teal-200 border border-teal-400/40 shadow-sm'
              : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900 border border-transparent'
          }`}
        >
          Repos ({githubRepos.length})
        </button>
        <button
          onClick={() => { setShowReposTab(false); onNavigatePage('agent'); }}
          className={`flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-medium transition cursor-pointer ${
            currentPage === 'agent'
              ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/40 shadow-sm'
              : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900 border border-transparent'
          }`}
        >
          <Bot className="h-3.5 w-3.5 text-cyan-400" />
          AI Agent
        </button>
      </div>

      {/* + New & Search */}
      <div className="space-y-2 p-3 border-b border-zinc-800/70">
        <button
          onClick={isAgentMode ? onNewAgentChat : onNewSession}
          className={`flex w-full items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-900/70 px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-900 transition cursor-pointer ${
            isAgentMode ? 'hover:border-cyan-400/40' : 'hover:border-teal-500/40'
          }`}
        >
          <Plus className={`h-4 w-4 ${isAgentMode ? 'text-cyan-400' : 'text-teal-400'}`} />
          {isAgentMode ? 'New Chat' : 'New'}
        </button>

        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-zinc-500" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={isAgentMode ? 'Search chats...' : 'Search history...'}
            className={`w-full rounded-lg border border-zinc-800/90 bg-zinc-950/80 py-1.5 pl-8 pr-3 text-xs text-zinc-200 placeholder:text-zinc-500 focus:outline-none ${
              isAgentMode ? 'focus:border-cyan-400/50' : 'focus:border-teal-500/50'
            }`}
          />
        </div>
      </div>

      {/* History */}
      <div className="flex-1 overflow-y-auto px-3 py-2.5">
        <div className="mb-2 flex items-center justify-between px-1">
          <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
            {showReposTab ? 'Your GitHub Repos' : isAgentMode ? 'Chat History' : 'History'}
          </span>
          {!isAgentMode && (
            <button
              onClick={() => setFilterOnlyIssues((v) => !v)}
              title="Filter repos with active findings"
              className={`rounded p-1 transition cursor-pointer ${
                filterOnlyIssues ? 'bg-teal-500/20 text-teal-400' : 'text-zinc-500 hover:text-zinc-300'
              }`}
            >
              <Filter className="h-3 w-3" />
            </button>
          )}
        </div>

        {showReposTab ? (
          githubRepos.length === 0 ? (
            <p className="px-2 py-4 text-xs text-zinc-600">
              No GitHub repositories found for this account yet.
            </p>
          ) : (
            <div className="space-y-1">
              {githubRepos
                .filter((r) => !searchQuery.trim() || r.full_name.toLowerCase().includes(searchQuery.toLowerCase()))
                .map((r) => (
                  <button
                    key={r.full_name}
                    onClick={() => {
                      setShowReposTab(false);
                      onSelectGithubRepo?.(r.full_name, r.default_branch || 'main');
                    }}
                    className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs text-zinc-300 hover:bg-teal-500/15 hover:text-white border border-transparent hover:border-teal-500/30 transition cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-mono font-medium">{r.full_name}</div>
                      <div className="text-[10px] text-zinc-500 font-mono">
                        {r.default_branch}{r.private ? ' · Private' : ''}{r.language ? ` · ${r.language}` : ''}
                      </div>
                    </div>
                  </button>
                ))}
            </div>
          )
        ) : isAgentMode ? (
          filteredChats.length === 0 ? (
            <p className="px-2 py-4 text-xs text-zinc-600">
              No AI Agent chats yet. Ask a question to start a thread.
            </p>
          ) : (
            <div className="space-y-1">
              {filteredChats.map((c) => {
                const isActive = c.id === activeAgentChatId;
                const menuOpen = openMenuId === `chat-${c.id}`;
                return (
                  <div key={c.id} className="group relative">
                    <button
                      onClick={() => onSelectAgentChat(c)}
                      className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs transition cursor-pointer ${
                        isActive
                          ? 'bg-cyan-500/15 text-zinc-100 border border-cyan-400/35'
                          : 'text-zinc-400 hover:bg-zinc-900/80 hover:text-zinc-200 border border-transparent'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <MessageSquare className="h-3.5 w-3.5 shrink-0 text-cyan-400/80" />
                        <div className="truncate">
                          <div className="truncate font-medium">{c.title}</div>
                          <div className="text-[10px] text-zinc-500 font-mono truncate">
                            {c.repoName || 'Standalone'}
                          </div>
                        </div>
                      </div>
                      <div className="ml-2 flex items-center gap-1 shrink-0">
                        <span className="rounded bg-zinc-950 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
                          {c.messages.length}
                        </span>
                        <span
                          role="button"
                          tabIndex={0}
                          aria-label="Chat options"
                          onClick={(e) => {
                            e.stopPropagation();
                            setOpenMenuId(menuOpen ? null : `chat-${c.id}`);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              e.stopPropagation();
                              setOpenMenuId(menuOpen ? null : `chat-${c.id}`);
                            }
                          }}
                          className={`rounded p-0.5 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200 transition ${
                            menuOpen ? 'opacity-100 bg-zinc-800 text-zinc-200' : 'opacity-60 group-hover:opacity-100'
                          }`}
                        >
                          <MoreVertical className="h-3.5 w-3.5" />
                        </span>
                      </div>
                    </button>

                    {menuOpen && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="absolute right-1 top-9 z-30 w-28 rounded-lg border border-zinc-800 bg-[#111618] p-1 shadow-xl"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenuId(null);
                            onDeleteAgentChat(c.id);
                          }}
                          className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-xs text-rose-400 hover:bg-rose-500/15 transition cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Delete
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )
        ) : filteredSessions.length === 0 ? (
          <p className="px-2 py-4 text-xs text-zinc-600">
            No scanned repositories yet. Start by cloning a repo.
          </p>
        ) : (
          <div className="space-y-1">
            {filteredSessions.map((s) => {
              const activeCount = s.findings.filter((f) => !f.fixed).length;
              const isActive = s.id === activeSessionId;
              const menuOpen = openMenuId === `session-${s.id}`;
              return (
                <div key={s.id} className="group relative">
                  <button
                    onClick={() => onSelectSession(s)}
                    className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs transition cursor-pointer ${
                      isActive
                        ? 'bg-zinc-800/90 text-zinc-100 border border-zinc-700/80'
                        : 'text-zinc-400 hover:bg-zinc-900/80 hover:text-zinc-200 border border-transparent'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`h-2 w-2 rounded-full shrink-0 ${
                          activeCount > 0 ? 'bg-teal-400' : 'bg-emerald-500'
                        }`}
                      />
                      <div className="truncate">
                        <div className="truncate font-medium">{s.repoName}</div>
                        <div className="text-[10px] text-zinc-500 font-mono">{s.branch}</div>
                      </div>
                    </div>
                    <div className="ml-2 flex items-center gap-1 shrink-0">
                      <span className="rounded bg-zinc-950 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
                        {activeCount}
                      </span>
                      <span
                        role="button"
                        tabIndex={0}
                        aria-label="Session options"
                        onClick={(e) => {
                          e.stopPropagation();
                          setOpenMenuId(menuOpen ? null : `session-${s.id}`);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            e.stopPropagation();
                            setOpenMenuId(menuOpen ? null : `session-${s.id}`);
                          }
                        }}
                        className={`rounded p-0.5 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200 transition ${
                          menuOpen ? 'opacity-100 bg-zinc-800 text-zinc-200' : 'opacity-60 group-hover:opacity-100'
                        }`}
                      >
                        <MoreVertical className="h-3.5 w-3.5" />
                      </span>
                    </div>
                  </button>

                  {menuOpen && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="absolute right-1 top-9 z-30 w-28 rounded-lg border border-zinc-800 bg-[#111618] p-1 shadow-xl"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setOpenMenuId(null);
                          onDeleteSession(s.id);
                        }}
                        className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-xs text-rose-400 hover:bg-rose-500/15 transition cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Delete
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Bottom User & Utility Links */}
      <div className="border-t border-zinc-800/80 p-3 space-y-2">
        <div className="flex items-center justify-between rounded-lg bg-zinc-900/60 px-2.5 py-2">
          <div className="flex items-center gap-2 min-w-0">
            {avatarUrl ? (
  <img
    src={avatarUrl}
    alt={userName}
    className="h-6 w-6 shrink-0 rounded-full object-cover border border-zinc-700"
  />
) : (
  <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-teal-600/30 text-[11px] font-semibold text-teal-200">
    {userName.slice(0, 1).toUpperCase()}
  </div>
)}
            <span className="truncate text-xs font-medium text-zinc-200">{userName}</span>
          </div>
          <ChevronDown className="h-3.5 w-3.5 text-zinc-500" />
        </div>

        <div className="grid grid-cols-2 gap-1 text-[11px] text-zinc-400">
          <button
            onClick={onOpenHelp}
            className="flex items-center gap-1.5 rounded-md px-2 py-1.5 hover:bg-zinc-900 hover:text-zinc-200 transition"
          >
            <HelpCircle className="h-3.5 w-3.5" />
            Get help
          </button>
          <button
            onClick={onOpenSettings}
            className="flex items-center gap-1.5 rounded-md px-2 py-1.5 hover:bg-zinc-900 hover:text-zinc-200 transition"
          >
            <Settings className="h-3.5 w-3.5" />
            Settings
          </button>
          <button
            onClick={onOpenInfo}
            className="flex items-center gap-1.5 rounded-md px-2 py-1.5 hover:bg-zinc-900 hover:text-zinc-200 transition"
          >
            <Info className="h-3.5 w-3.5" />
            Info
          </button>
          <button
            onClick={onLogout}
            className="flex items-center gap-1.5 rounded-md px-2 py-1.5 hover:bg-zinc-900 hover:text-teal-400 transition"
          >
            <LogOut className="h-3.5 w-3.5" />
            Log Out
          </button>
        </div>
      </div>
    </aside>
  );
};
