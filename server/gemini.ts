import { GoogleGenAI } from '@google/genai';

const apiKey = process.env.GEMINI_API_KEY?.trim();
const ai = apiKey ? new GoogleGenAI({ apiKey }) : null;
const MODELS = ['gemini-3.6-flash', 'gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-3-flash-preview'];

export interface ChatTurn {
  role: string;
  content: string;
}

export interface AgentActionResult {
  action: 'reply' | 'patch' | 'off_topic';
  reply: string;
  patch?: {
    file: string;
    before: string;
    after: string;
    explanation: string;
  };
}

const CHAT_SYSTEM_PROMPT = `You are SYNTEHOR, a sharp, proactive AI software engineer and security reviewer.
- Be direct, warm, and clear—lead with the answer, skip filler, and explain the "why" concisely.
- Format code snippets in fenced code blocks and use short bullet points for multi-step explanations.
- Only decline clearly non-technical topics (like weather, recipes, or sports); help freely with all coding, architecture, debugging, security, and GitHub workflows.`;

async function generateWithFallback(contents: string, config?: Record<string, unknown>) {
  if (!ai) return null;
  let lastErr: unknown;
  for (const model of MODELS) {
    try {
      return await ai.models.generateContent({ model, contents, config });
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr;
}

export async function askGemini(
  prompt: string,
  context = '',
  history: ChatTurn[] = []
): Promise<string | null> {
  if (!ai) return null;

  const historyText = history
    .slice(-10)
    .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`)
    .join('\n');

  const fullPrompt = [
    context ? `Repository Context:\n${context}` : '',
    historyText ? `Conversation History:\n${historyText}` : '',
    `User: ${prompt}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  const response = await generateWithFallback(fullPrompt, { systemInstruction: CHAT_SYSTEM_PROMPT });
  return response?.text ?? null;
}

export async function askGeminiJson<T>(prompt: string, context = ''): Promise<T | null> {
  if (!ai) return null;
  const response = await generateWithFallback(context ? `${context}\n\n${prompt}` : prompt, {
    responseMimeType: 'application/json',
    systemInstruction: 'You are a strict static security and code-quality analyzer. Return valid JSON only.',
  });
  try {
    return response?.text ? (JSON.parse(response.text) as T) : null;
  } catch {
    return null;
  }
}

export async function runGeminiAgentTurn(params: {
  prompt: string;
  context: string;
  history: ChatTurn[];
  mode: 'chat' | 'fix';
}): Promise<AgentActionResult | null> {
  if (!ai) return null;

  const historyText = params.history
    .slice(-10)
    .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`)
    .join('\n');

  const instruction = `You are SYNTEHOR, an expert AI coding and security agent operating inside a sandboxed GitHub repository.
Current UI Mode: ${params.mode.toUpperCase()}
- If the user asks a question, wants an explanation, code review, summary, or advice (or if UI Mode is CHAT and they did not explicitly ask to edit/fix a file), set "action": "reply" and write a clear, well-structured Markdown response in "reply".
- If the user asks to fix, rewrite, refactor, or patch code (or if UI Mode is FIX and they ask to fix an issue), set "action": "patch" and provide:
  - "file": exact relative file path from the repository
  - "before": an EXACT verbatim multi-line or single-line substring from that file shown in Repository Context (must match character-for-character)
  - "after": the complete improved replacement code
  - "explanation": 1-2 sentences explaining what changed and why
  - "reply": short summary of the fix plan
- If the request is completely unrelated to software, code, or security (e.g. weather, recipes, jokes), set "action": "off_topic".

Return ONLY valid JSON:
{"action":"reply"|"patch"|"off_topic","reply":"...","patch":{"file":"...","before":"...","after":"...","explanation":"..."}}`;

  const contents = [
    `Repository Context:\n${params.context}`,
    historyText ? `Conversation History:\n${historyText}` : '',
    `User Request: ${params.prompt}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  const response = await generateWithFallback(contents, {
    responseMimeType: 'application/json',
    systemInstruction: instruction,
  });

  try {
    return response?.text ? (JSON.parse(response.text) as AgentActionResult) : null;
  } catch {
    return null;
  }
}

export async function testAi() {
  if (!apiKey || !ai) {
    return { ok: false, reason: "Missing GEMINI_API_KEY in environment variables" };
  }
  for (const model of MODELS) {
    try {
      const res = await ai.models.generateContent({ model, contents: 'Reply with OK' });
      return { ok: true, model, reply: res.text ?? 'OK' };
    } catch {
      // try next fallback model
    }
  }
  return { ok: false, reason: "All Gemini fallback models returned an error" };
}
