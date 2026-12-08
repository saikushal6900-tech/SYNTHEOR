import React, { useEffect, useRef, useState } from 'react';
import { Sidebar, type PageView } from './components/Sidebar';
import { ReviewPage } from './components/ReviewPage';
import { ReportPage } from './components/ReportPage';
import { AgentPage } from './components/AgentPage';
import { HelpModal, InfoModal, SettingsModal } from './components/Modals';
import type { AgentChatThread, AgentMessage, AppSettings, Finding, ScanSession } from './types';

const AGENT_CHATS_KEY = 'stackshield-agent-chats';
function getClientId(): string {
  let id = localStorage.getItem('syntheor-client-id');
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem('syntheor-client-id', id);
  }
  return id;
}
export function App() {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [pageHistory, setPageHistory] = useState<PageView[]>(['review']);
  const [sessions, setSessions] = useState<ScanSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [selectedFindingForAgent, setSelectedFindingForAgent] = useState<Finding | null>(null);
  const [agentChats, setAgentChats] = useState<AgentChatThread[]>(() => {
    try {
      const raw = localStorage.getItem(AGENT_CHATS_KEY);
      return raw ? (JSON.parse(raw) as AgentChatThread[]) : [];
    } catch {
      return [];
    }
  });
  const [activeAgentChatId, setActiveAgentChatId] = useState<string | null>(null);
  const activeAgentChatIdRef = useRef<string | null>(null);
  const agentChatsRef = useRef<AgentChatThread[]>(agentChats);
  agentChatsRef.current = agentChats;
  activeAgentChatIdRef.current = activeAgentChatId;
  const [modal, setModal] = useState<'help' | 'info' | 'settings' | null>(null);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [wakingUp, setWakingUp] = useState(false);
  const [githubRepos, setGithubRepos] = useState<{ full_name: string; default_branch: string; private: boolean; language: string | null }[]>([]);
  const SETTINGS_KEY = 'syntheor-settings';
const [settings, setSettings] = useState<AppSettings>(() => {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) return JSON.parse(raw) as AppSettings;
  } catch {
    // ignore storage errors
  }
  return {
    autoApproveLowRisk: false,
    githubToken: '',
    llmApiKey: '',
    userName: 'Developer',
  };
});

useEffect(() => {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage errors
  }
}, [settings]);

  const currentPage = pageHistory[pageHistory.length - 1];
  const activeSession = sessions.find((s) => s.id === activeSessionId) ?? null;
  const activeAgentChat = agentChats.find((c) => c.id === activeAgentChatId) ?? null;

  useEffect(() => {
    try {
      localStorage.setItem(AGENT_CHATS_KEY, JSON.stringify(agentChats));
    } catch {
      // ignore storage quota errors
    }
  }, [agentChats]);

  useEffect(() => {
    fetch('/api/sessions', {
  headers: { 'x-client-id': getClientId() },
})
      .then((r) => (r.ok ? r.json() : []))
      .then((list: ScanSession[]) => {
        if (Array.isArray(list)) setSessions(list);
      })
      .catch(() => { });
  }, []);
  useEffect(() => {
    fetch('/api/chats', { headers: { 'x-client-id': getClientId() } })
      .then((r) => (r.ok ? r.json() : []))
      .then((list: AgentChatThread[]) => {
        if (Array.isArray(list) && list.length > 0) setAgentChats(list);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const t = setTimeout(() => setWakingUp(true), 3000);
    fetch('/api/health')
      .finally(() => {
        clearTimeout(t);
        setWakingUp(false);
      });
  }, []);

  useEffect(() => {
    if (!isAuthenticated && !settings.githubToken) return;
    fetch('/api/github/repos', {
      credentials: 'include',
      headers: settings.githubToken ? { Authorization: `Bearer ${settings.githubToken}` } : {},
    })
      .then((r) => (r.ok ? r.json() : []))
      .then((list) => {
        if (Array.isArray(list)) setGithubRepos(list);
      })
      .catch(() => {});
  }, [isAuthenticated, settings.githubToken]);

  useEffect(() => {
    fetch('/api/auth/me', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.authenticated) {
          setIsAuthenticated(true);
          setSettings((prev) => ({
            ...prev,
            userName: d.login || prev.userName,
            avatarUrl: d.avatarUrl || prev.avatarUrl,
          }));
        }
      })
      .catch(() => {});
  }, []);

  const handleLogout = () => {
    fetch('/api/auth/logout', { method: 'POST', credentials: 'include' }).catch(() => {});
    setIsAuthenticated(false);
  localStorage.removeItem(SETTINGS_KEY);
  setSettings((prev) => ({ ...prev, githubToken: '', userName: 'Developer' }));
  setActiveSessionId(null);
  setPageHistory(['review']);
};

  useEffect(() => {
    const hash = window.location.hash;
    if (hash.startsWith('#github_token=')) {
      const token = decodeURIComponent(hash.replace('#github_token=', ''));
      setSettings((prev) => ({ ...prev, githubToken: token }));
      window.history.replaceState(null, '', window.location.pathname);

      fetch('/api/github/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data?.ok && data.login) {
  setSettings((prev) => ({
    ...prev,
    userName: data.login,
    avatarUrl: data.avatarUrl || '',
  }));
}

        })
        .catch(() => {});
    }
  }, []);

  const navigateTo = (page: PageView) => {
    setPageHistory((prev) => (prev[prev.length - 1] === page ? prev : [...prev, page]));
  };

  const handleBack = () => {
    setPageHistory((prev) => (prev.length > 1 ? prev.slice(0, -1) : prev));
  };

  const handleNewSession = () => {
    setSelectedFindingForAgent(null);
    setActiveSessionId(null);
    setPageHistory(['review']);
  };

  const handleNewAgentChat = () => {
    setSelectedFindingForAgent(null);
    setActiveAgentChatId(null);
    navigateTo('agent');
  };

  const handleSelectAgentChat = (chat: AgentChatThread) => {
    setSelectedFindingForAgent(null);
    setActiveAgentChatId(chat.id);
    if (chat.sessionId) {
      setActiveSessionId(chat.sessionId);
    }
    navigateTo('agent');
  };

  const handleAgentMessagesChange = (
    updater: AgentMessage[] | ((prev: AgentMessage[]) => AgentMessage[])
  ) => {
    const currentId = activeAgentChatIdRef.current;
    const existing = agentChatsRef.current.find((c) => c.id === currentId);
    const prevMessages = existing?.messages ?? [];
    const nextMessages = typeof updater === 'function' ? updater(prevMessages) : updater;
    if (nextMessages.length === 0) return;

    const firstUser = nextMessages.find((m) => m.role === 'user');
    const title = firstUser
      ? firstUser.content.slice(0, 42) + (firstUser.content.length > 42 ? '…' : '')
      : activeSession
      ? `Review: ${activeSession.repoName}`
      : 'AI Agent Chat';

    if (existing) {
      const updatedList = agentChatsRef.current
        .map((c) =>
          c.id === existing.id
            ? {
                ...c,
                title: c.title === 'AI Agent Chat' ? title : c.title,
                sessionId: c.sessionId ?? activeSessionId,
                repoName: c.repoName ?? activeSession?.repoName,
                updatedAt: new Date().toISOString(),
                messages: nextMessages,
              }
            : c
        )
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      agentChatsRef.current = updatedList;
      setAgentChats(updatedList);
      const saved = updatedList.find((c) => c.id === existing.id);
      if (saved) {
        fetch('/api/chats', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-client-id': getClientId() },
          body: JSON.stringify(saved),
        }).catch(() => {});
      }
      return;
    }

    const newId = `chat-${Date.now()}`;
    activeAgentChatIdRef.current = newId;
    setActiveAgentChatId(newId);
    const created: AgentChatThread = {
      id: newId,
      title,
      sessionId: activeSessionId,
      repoName: activeSession?.repoName,
      updatedAt: new Date().toISOString(),
      messages: nextMessages,
    };
    const nextList = [created, ...agentChatsRef.current];
    agentChatsRef.current = nextList;
    setAgentChats(nextList);
    fetch('/api/chats', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-client-id': getClientId() },
      body: JSON.stringify(created),
    }).catch(() => {});
  };

  const handleStartScan = async (repoInput: string, branch: string) => {
    setIsScanning(true);
    setScanError(null);
    try {
      const [res] = await Promise.all([
        fetch('/api/scan', {
          method: 'POST',
          credentials: 'include',
          headers: {
  'Content-Type': 'application/json',
  'x-client-id': getClientId(),
},
          body: JSON.stringify({ repoInput, branch, githubToken: settings.githubToken }),
        }),
        // Minimum 1.8s so the live clone stream transition is smooth and readable
        new Promise((resolve) => setTimeout(resolve, 1800)),
      ]);
      const raw = await res.text();
      let data: Record<string, unknown> | null = null;
      if (raw) {
        try {
          data = JSON.parse(raw) as Record<string, unknown>;
        } catch {
          data = null;
        }
      }
      if (!res.ok || !data) {
        const errMsg = typeof data?.error === 'string' ? data.error : null;
        setScanError(errMsg || `Scan failed with HTTP ${res.status}. Ensure the SYNTEHOR API server is running on port 3001.`);
        return;
      }
      const session = data as unknown as ScanSession;
      setSessions((prev) => [session, ...prev.filter((s) => s.id !== session.id)]);
      setActiveSessionId(session.id);
      navigateTo('report');
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'Unable to reach SYNTEHOR API');
    } finally {
      setIsScanning(false);
    }
  };

  const handleSessionUpdate = (updated: ScanSession) => {
    setSessions((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
  };

  const handleRescan = async (branch: string) => {
    if (!activeSession) return;
    const res = await fetch(`/api/sessions/${activeSession.id}/rescan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ branch }),
    });
    if (res.ok) {
      const updated: ScanSession = await res.json();
      handleSessionUpdate(updated);
    }
  };

  const handleFixFinding = (finding: Finding) => {
    setActiveAgentChatId(null);
    setSelectedFindingForAgent(finding);
    navigateTo('agent');
  };

  const handleFixAll = () => {
    const firstActive = activeSession?.findings.find((f) => !f.fixed) ?? null;
    setActiveAgentChatId(null);
    setSelectedFindingForAgent(firstActive);
    navigateTo('agent');
  };

  const handleSelectSession = (session: ScanSession) => {
    setActiveSessionId(session.id);
    setSelectedFindingForAgent(null);
    navigateTo('report');
  };

  const handleDeleteSession = async (sessionId: string) => {
    try {
      await fetch(`/api/sessions/${sessionId}`, { method: 'DELETE' });
    } catch {
      // still remove locally if server is unreachable
    }
    setSessions((prev) => prev.filter((s) => s.id !== sessionId));
    if (activeSessionId === sessionId) {
      setActiveSessionId(null);
      setSelectedFindingForAgent(null);
      setPageHistory(['review']);
    }
  };

  const handleDeleteAgentChat = (chatId: string) => {
    fetch(`/api/chats/${chatId}`, { method: 'DELETE' }).catch(() => {});
    setAgentChats((prev) => {
      const next = prev.filter((c) => c.id !== chatId);
      agentChatsRef.current = next;
      return next;
    });
    if (activeAgentChatId === chatId) {
      activeAgentChatIdRef.current = null;
      setActiveAgentChatId(null);
    }
  };
if (!isAuthenticated && !settings.githubToken) {
  return (
    <div className="flex min-h-screen w-screen items-center justify-center bg-[#09090b] p-6 text-zinc-100">
      <div className="w-full max-w-md rounded-2xl border border-zinc-800 bg-[#111114] p-8 text-center shadow-2xl space-y-5">
        <h1 className="text-2xl font-bold tracking-tight">SYNTHEOR</h1>
        <p className="text-sm text-zinc-400">
          Sign in with your GitHub account to create your profile, scan repositories, and fix code with Gemini AI.
        </p>
        <a
          href="/api/auth/github"
          className="inline-flex w-full items-center justify-center rounded-xl bg-teal-600 px-4 py-3 text-sm font-semibold text-white hover:bg-teal-500 transition"
        >
          Sign in with GitHub
        </a>
      </div>
    </div>
  );
}

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[#09090b] text-zinc-100">
      <Sidebar
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
        currentPage={currentPage}
        canGoBack={pageHistory.length > 1}
        onBack={handleBack}
        onNewSession={handleNewSession}
        onNewAgentChat={handleNewAgentChat}
        onNavigatePage={(p) => {
          if (p === 'agent') setSelectedFindingForAgent(null);
          navigateTo(p);
        }}
        sessions={sessions}
        activeSessionId={activeSessionId}
        onSelectSession={handleSelectSession}
        onDeleteSession={handleDeleteSession}
        agentChats={agentChats}
        activeAgentChatId={activeAgentChatId}
        onSelectAgentChat={handleSelectAgentChat}
        onDeleteAgentChat={handleDeleteAgentChat}
        githubRepos={githubRepos}
        onSelectGithubRepo={(repo, br) => handleStartScan(repo, br)}
        userName={settings.userName}
        avatarUrl={settings.avatarUrl}
        onOpenHelp={() => setModal('help')}
        onOpenInfo={() => setModal('info')}
        onOpenSettings={() => setModal('settings')}
        onLogout={handleLogout}
      />

      <main className="flex flex-1 flex-col overflow-hidden">
        {wakingUp && (
          <div className="bg-amber-500/15 border-b border-amber-500/30 px-4 py-1.5 text-center text-xs text-amber-200">
            ⏳ Server is waking up on Render's free tier (up to 60s)...
          </div>
        )}
        <div
          key={`${currentPage}-${activeSessionId ?? 'none'}`}
          className="animate-page-enter flex flex-1 flex-col overflow-hidden"
        >
          {currentPage === 'review' && (
            <ReviewPage
              isScanning={isScanning}
              scanError={scanError}
              githubToken={settings.githubToken}
              onStartScan={handleStartScan}
            />
          )}

          {currentPage === 'report' && activeSession && (
            <ReportPage
              session={activeSession}
              onRescan={handleRescan}
              onFixFinding={handleFixFinding}
              onFixAll={handleFixAll}
              onOpenNewSession={handleNewSession}
              onOpenAgent={() => {
                setSelectedFindingForAgent(null);
                navigateTo('agent');
              }}
            />
          )}

          {currentPage === 'agent' && (
            <AgentPage
              session={activeSession}
              sessions={sessions}
              initialFinding={selectedFindingForAgent}
              autoApproveLowRisk={settings.autoApproveLowRisk}
              githubToken={settings.githubToken}
              userName={settings.userName}
              messages={activeAgentChat?.messages ?? []}
              onMessagesChange={handleAgentMessagesChange}
              onNewChat={handleNewAgentChat}
              onSelectSession={(s) => setActiveSessionId(s.id)}
              onSessionUpdate={handleSessionUpdate}
              onBackToReport={() => navigateTo('report')}
            />
          )}
        </div>
      </main>

      {modal === 'help' && <HelpModal onClose={() => setModal(null)} />}
      {modal === 'info' && <InfoModal onClose={() => setModal(null)} />}
      {modal === 'settings' && (
        <SettingsModal
          settings={settings}
          onSave={setSettings}
          onClose={() => setModal(null)}
        />
      )}
    </div>
  );
}

export default App;
