import { GoogleGenAI } from '@google/genai';

const apiKey = process.env.GEMINI_API_KEY?.trim();
const ai = apiKey ? new GoogleGenAI({ apiKey }) : null;

export interface ChatTurn {
  role: string;
  content: string;
}

export async function askGemini(
  prompt: string,
  context = '',
  history: ChatTurn[] = []
): Promise<string | null> {
  if (!ai) return null;

  const historyText = history
    .slice(-8)
    .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`)
    .join('\n');

  const fullPrompt = [
    context ? `Context:\n${context}` : '',
    historyText ? `Conversation so far:\n${historyText}` : '',
    `User: ${prompt}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  const response = await ai.models.generateContent({
    model: 'gemini-3.8-flash',
    contents: fullPrompt,
    config: {
      systemInstruction:
        'You are SYNTEHOR, an expert software security reviewer and coding assistant. Give concise, practical, production-grade explanations and exact code fixes.',
    },
  });

  return response.text ?? null;
}

export async function askGeminiJson<T>(prompt: string, context = ''): Promise<T | null> {
  if (!ai) return null;
  const response = await ai.models.generateContent({
    model: 'gemini-3.8-flash',
    contents: context ? `${context}\n\n${prompt}` : prompt,
    config: {
      responseMimeType: 'application/json',
      systemInstruction:
        'You are a strict static security and code-quality analyzer. Return valid JSON only.',
    },
  });
  try {
    return response.text ? (JSON.parse(response.text) as T) : null;
  } catch {
    return null;
  }
}
