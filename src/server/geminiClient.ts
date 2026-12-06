import { GoogleGenAI, type GenerateContentParameters, type GenerateContentResponse } from '@google/genai';

// Free-tier models by default. Override with GEMINI_MODEL / GEMINI_FALLBACK_MODEL; never hard-code
// a paid or preview model here.
export const PRIMARY_RESEARCH_MODEL = (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim();
export const FALLBACK_RESEARCH_MODEL = (process.env.GEMINI_FALLBACK_MODEL || 'gemini-3.1-flash-lite').trim();

let cachedClient: GoogleGenAI | null = null;
let cachedKey: string | undefined;

export function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets (AI Studio), your Vercel project environment variables, or your local .env file.'
    );
  }
  if (!cachedClient || cachedKey !== apiKey) {
    cachedKey = apiKey;
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedClient;
}

function isQuotaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED') || msg.toLowerCase().includes('quota');
}

function isTransientError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('503') ||
    msg.includes('500') ||
    msg.includes('UNAVAILABLE') ||
    msg.toLowerCase().includes('high demand') ||
    msg.toLowerCase().includes('temporarily') ||
    msg.toLowerCase().includes('overloaded')
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Calls Gemini with retries and a free-tier fallback model. The request is never altered:
 * if Google Search grounding was requested and is unavailable, the call FAILS instead of
 * silently re-running without search (that would let the model answer from memory).
 */
export async function generateContentResilient(
  params: Omit<GenerateContentParameters, 'model'>
): Promise<GenerateContentResponse> {
  const ai = getGeminiClient();
  const models = Array.from(new Set([PRIMARY_RESEARCH_MODEL, FALLBACK_RESEARCH_MODEL]));

  let lastError: unknown;
  for (const model of models) {
    const maxAttempts = 3;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        return await ai.models.generateContent({ ...params, model });
      } catch (err) {
        lastError = err;
        const status = Number((err as { status?: unknown } | null)?.status);
        if (status === 404 || isQuotaError(err)) break; // try the other free text model
        if (isTransientError(err) && attempt < maxAttempts) {
          await sleep(1500 * attempt);
          continue;
        }
        if (!isTransientError(err)) throw err;
      }
    }
  }

  const rawMsg = lastError instanceof Error ? lastError.message : String(lastError);
  if (isQuotaError(lastError)) {
    throw new Error(
      `Gemini free-tier quota reached on ${models.join(' and ')} (HTTP 429). No answer was produced from memory. Wait a minute and retry.`
    );
  }
  if (isTransientError(lastError)) {
    throw new Error('Gemini API is temporarily experiencing high demand (HTTP 503). Please retry in a few seconds.');
  }
  throw new Error(rawMsg);
}
