import { GoogleGenAI } from '@google/genai';

const apiKey = process.env.GEMINI_API_KEY?.trim();
const ai = apiKey ? new GoogleGenAI({ apiKey }) : null;

export async function askGemini(prompt: string, context = ''): Promise<string | null> {
  if (!ai) return null;

  const response = await ai.models.generateContent({
    model: 'gemini-3.8-flash',
    contents: context ? `${context}\n\nUser question: ${prompt}` : prompt,
    config: {
      systemInstruction:
        'You are SYNTEHOR, a concise code-only security reviewer and fix assistant. Give clear, practical fixes.',
    },
  });

  return response.text ?? null;
}
