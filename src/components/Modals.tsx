import React from 'react';
import { ShieldCheck, X } from 'lucide-react';
import type { AppSettings } from '../types';

interface ModalProps {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}

const ModalShell: React.FC<ModalProps> = ({ title, onClose, children }) => (
  <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
    <div className="w-full max-w-lg rounded-2xl border border-zinc-800 bg-[#111114] shadow-2xl">
      <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-3.5">
        <h3 className="text-sm font-semibold text-zinc-100">{title}</h3>
        <button
          onClick={onClose}
          className="rounded-md p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="p-5 text-xs text-zinc-300 space-y-3 max-h-[75vh] overflow-y-auto">
        {children}
      </div>
    </div>
  </div>
);

export const HelpModal: React.FC<{ onClose: () => void }> = ({ onClose }) => (
  <ModalShell title="SYNTEHOR — Help & Supported Stacks" onClose={onClose}>
    <p>
      <strong>Stage 1 (Repo Reviewer):</strong> Paste any public GitHub URL or{' '}
      <code>owner/repo</code>, select a branch, and click <strong>Clone &amp; Analyse</strong>.
      SYNTEHOR detects your stack and runs SAST, SCA, Secrets, IaC, and Linter analyzers in
      parallel, normalizing all findings into SARIF 2.1.0.
    </p>
    <p>
      <strong>Stage 2 (AI Fix Agent):</strong> Click <strong>Fix</strong> on any finding (or{' '}
      <strong>Open Fix Agent</strong>) to inspect the issue, apply patches in an isolated sandbox,
      verify with a rescan, and open a PR on a new branch.
    </p>
    <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3 space-y-1 font-mono text-[11px] text-zinc-400">
      <div>• Web Frontend: React, Next.js, Vue, Angular, Svelte, Tailwind</div>
      <div>• Web Backend: Node/Express/Nest/Fastify, Python/Django/Flask/FastAPI, Go, Java, C#, PHP, Ruby</div>
      <div>• Databases &amp; AI/ML: Postgres, MongoDB, Redis, Pinecone, PyTorch, LangChain</div>
      <div>• DevOps &amp; Security: Docker, GitHub Actions, Terraform, SAST/SCA/Secrets</div>
    </div>
  </ModalShell>
);

export const InfoModal: React.FC<{ onClose: () => void }> = ({ onClose }) => (
  <ModalShell title="Architecture & Safety Rules" onClose={onClose}>
    <div className="flex items-center gap-2 text-teal-300 font-medium">
      <ShieldCheck className="h-4 w-4" />
      <span>Zero-Trust Sandbox &amp; Human Approval Gate</span>
    </div>
    <ul className="list-disc pl-5 space-y-1.5 text-zinc-300">
      <li><strong>Never push to main:</strong> Always creates a dedicated <code>stackshield/fix-*</code> branch and opens a PR.</li>
      <li><strong>Human approval gate:</strong> Every code diff is shown for explicit review before applying or pushing.</li>
      <li><strong>Verify every fix:</strong> Re-runs tests, linters, and scanners in the isolated sandbox after each edit.</li>
      <li><strong>Code-only guardrail:</strong> The Fix Agent only answers questions about the repository code, findings, and PRs.</li>
      <li><strong>Audit log &amp; Undo:</strong> Every agent action is recorded and can be reverted with one click.</li>
    </ul>
  </ModalShell>
);

export const SettingsModal: React.FC<{
  settings: AppSettings;
  onSave: (next: AppSettings) => void;
  onClose: () => void;
}> = ({ settings, onSave, onClose }) => {
  const [draft, setDraft] = React.useState(settings);

  return (
    <ModalShell title="SYNTEHOR Settings" onClose={onClose}>
      <div className="space-y-4">
        <div>
          <label className="block text-zinc-400 mb-1">Display Name</label>
          <input
            type="text"
            value={draft.userName}
            onChange={(e) => setDraft({ ...draft, userName: e.target.value })}
            className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-teal-500/50 focus:outline-none"
          />
        </div>

        <label className="flex items-start gap-3 rounded-lg border border-zinc-800 bg-zinc-950/70 p-3 cursor-pointer">
          <input
            type="checkbox"
            checked={draft.autoApproveLowRisk}
            onChange={(e) => setDraft({ ...draft, autoApproveLowRisk: e.target.checked })}
            className="mt-0.5 accent-teal-500"
          />
          <div>
            <div className="font-medium text-zinc-200">Auto-approve low-risk fixes (opt-in)</div>
            <div className="text-zinc-500 text-[11px]">
              Automatically applies low/info severity fixes in the sandbox. Critical/high fixes still require human approval.
            </div>
          </div>
        </label>

        <div>
          <label className="block text-zinc-400 mb-1">GitHub App / Least-Privilege Token (optional)</label>
          <input
            type="password"
            value={draft.githubToken}
            onChange={(e) => setDraft({ ...draft, githubToken: e.target.value })}
            placeholder="contents:write, pull_requests:write"
            className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 font-mono text-xs text-zinc-100 focus:border-teal-500/50 focus:outline-none"
          />
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button
            onClick={onClose}
            className="rounded-lg border border-zinc-800 px-3 py-1.5 text-zinc-300 hover:bg-zinc-900"
          >
            Cancel
          </button>
          <button
            onClick={() => {
              onSave(draft);
              onClose();
            }}
            className="rounded-lg bg-teal-600 px-4 py-1.5 font-medium text-white hover:bg-teal-500"
          >
            Save Settings
          </button>
        </div>
      </div>
    </ModalShell>
  );
};
