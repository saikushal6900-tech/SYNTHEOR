export type FindingCategory = 'Security' | 'Code error' | 'Dependencies' | 'Secrets';

export type Severity = 'critical' | 'high' | 'medium' | 'low' | 'info';

export interface Finding {
  id: string;
  ruleId: string;
  title: string;
  description: string;
  plainExplanation: string;
  exploitability: string;
  category: FindingCategory;
  severity: Severity;
  file: string;
  line: number;
  endLine?: number;
  snippet: string;
  tool: string;
  fixed?: boolean;
  suggestedPatch?: {
    before: string;
    after: string;
    summary: string;
  };
}

export interface LanguageStat {
  name: string;
  percentage: number;
  bytes: number;
  color: string;
}

export interface StackInfo {
  category: string;
  items: string[];
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  action: string;
  detail: string;
  file?: string;
  canUndo?: boolean;
  undone?: boolean;
}

export interface ScanSession {
  id: string;
  repoInput: string;
  owner: string;
  repoName: string;
  branch: string;
  availableBranches: string[];
  createdAt: string;
  status: 'scanning' | 'ready' | 'error';
  sourceMode: 'github' | 'sandbox-sample';
  sandboxPath: string;
  languages: LanguageStat[];
  stacks: StackInfo[];
  findings: Finding[];
  sarif: Record<string, unknown>;
  fileTree: string[];
  auditLog: AuditLogEntry[];
}

export interface AgentMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: string;
  steps?: { label: string; status: 'done' | 'running' | 'failed' }[];
  diff?: {
    file: string;
    findingId?: string;
    before: string;
    after: string;
    unified: string;
    applied?: boolean;
    verified?: boolean;
    pushedBranch?: string;
    prUrl?: string;
  };
  requiresApproval?: boolean;
}

export interface AgentChatThread {
  id: string;
  title: string;
  sessionId: string | null;
  repoName?: string;
  updatedAt: string;
  messages: AgentMessage[];
}

export interface AppSettings {
  autoApproveLowRisk: boolean;
  githubToken: string;
  llmApiKey: string;
  userName: string;
  avatarUrl?: string;
}
