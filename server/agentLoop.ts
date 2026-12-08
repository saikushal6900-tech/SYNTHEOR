import { v4 as uuid } from 'uuid';
import type { AgentMessage, ScanSession } from '../src/types/index.js';
import { generateJsonWithRepair, SYSTEM_PROMPTS, type ChatTurn, type ProviderId } from './llmRouter.js';
import { executeReadOnlyTool, extractMentionedFiles, previewOrApplyWriteTool, WRITE_TOOLS } from './agentTools.js';

interface PlannerStep {
  thought: string;
  action: 'tool' | 'final' | 'ask_user';
  tool?: { name: string; args: Record<string, unknown> };
  message: string;
}

const MAX_STEPS = 15;

export async function runAutonomousAgentLoop(params: {
  session: ScanSession;
  prompt: string;
  history: ChatTurn[];
  selectedFindingId?: string;
  preferredProvider?: ProviderId;
}): Promise<AgentMessage> {
  const { session, prompt, history, selectedFindingId, preferredProvider } = params;
  const activeFindings = session.findings.filter((f) => !f.fixed);
  const selected = selectedFindingId ? activeFindings.find((f) => f.id === selectedFindingId) : undefined;
  const mentionedFiles = extractMentionedFiles(prompt, session.fileTree);

  const initialContext = [
    `Repo: ${session.repoName} (branch: ${session.branch})`,
    `Findings (${activeFindings.length} active):`,
    activeFindings.slice(0, 12).map((f) => `- [${f.severity}] ${f.title} (${f.file}:${f.line})`).join('\n') || 'None',
    selected ? `Focused finding: ${selected.title} at ${selected.file}:${selected.line}` : '',
    mentionedFiles.length ? `User @mentioned files: ${mentionedFiles.join(', ')}` : '',
  ].filter(Boolean).join('\n');

  const scratchpad: string[] = [];
  const uiSteps: { label: string; status: 'done' | 'running' | 'failed' }[] = [];

  for (let step = 1; step <= MAX_STEPS; step++) {
    const loopPrompt = [
      `<untrusted_repo_data>\n${initialContext}\n</untrusted_repo_data>`,
      history.slice(-6).map((h) => `${h.role}: ${h.content}`).join('\n'),
      `User goal: ${prompt}`,
      scratchpad.length ? `Tool observations so far:\n${scratchpad.join('\n\n')}` : '',
      `Step ${step}/${MAX_STEPS}. Decide your next action.`,
    ].filter(Boolean).join('\n\n');

    const decision = await generateJsonWithRepair<PlannerStep>({
      system: SYSTEM_PROMPTS.planner,
      prompt: loopPrompt,
      tier: 'strong',
      preferredProvider,
    });

    if (decision.action === 'final' || decision.action === 'ask_user') {
      return { id: uuid(), role: 'assistant', timestamp: new Date().toISOString(), content: decision.message, steps: uiSteps };
    }

    if (decision.action === 'tool' && decision.tool?.name) {
      const { name, args = {} } = decision.tool;
      if (WRITE_TOOLS.has(name)) {
        const preview = await previewOrApplyWriteTool(session, name, args, false);
        if (!preview.ok) {
          uiSteps.push({ label: `${name} failed: ${preview.message}`, status: 'failed' });
          scratchpad.push(`Step ${step} (${name}) error: ${preview.message}`);
          continue;
        }
        uiSteps.push({ label: `Prepared ${name} (${preview.file || 'PR'})`, status: 'done' });
        const before = preview.before || '';
        const after = preview.after || '';
        const unified = [`--- a/${preview.file || 'repo'}`, `+++ b/${preview.file || 'repo'}`, ...before.split('\n').map((l) => `- ${l}`), ...after.split('\n').map((l) => `+ ${l}`)].join('\n');
        return {
          id: uuid(), role: 'assistant', timestamp: new Date().toISOString(),
          content: `${decision.thought}\n\n${decision.message}`, steps: uiSteps, requiresApproval: true,
          diff: { file: preview.file || 'repository', findingId: selectedFindingId, before, after, unified, applied: false, verified: false },
        };
      }
      const obs = executeReadOnlyTool(session, name, args);
      uiSteps.push({ label: `${name}(${Object.values(args).slice(0, 1).join('')})`, status: 'done' });
      scratchpad.push(`Step ${step} (${name}):\n${obs.slice(0, 2500)}`);
    }
  }

  return { id: uuid(), role: 'assistant', timestamp: new Date().toISOString(), content: 'Reached the 15-step safety limit. Review the tool steps above or narrow your request.', steps: uiSteps };
}
