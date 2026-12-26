import { config } from './config.js';

export interface GeminiCallResult<T> {
  data: T;
  usedFallback: boolean;
  modelUsed: string | null;
}

const DEFAULT_MODEL_CHAIN = [
  'gemini-3.8-flash',
  'gemini-3.5-flash-lite',
  'gemini-helium',
];

function stripJsonFences(raw: string): string {
  const trimmed = raw.trim();
  const fenceMatch = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  return fenceMatch ? fenceMatch[1].trim() : trimmed;
}

function buildModelChain(preferredModel: string): string[] {
  const seen = new Set<string>();
  const chain: string[] = [];
  for (const m of [preferredModel, ...DEFAULT_MODEL_CHAIN]) {
    const clean = (m || '').trim();
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      chain.push(clean);
    }
  }
  return chain;
}

async function callGeminiDeveloperApi(
  modelName: string,
  apiKey: string,
  prompt: string,
  signal: AbortSignal
): Promise<unknown> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    modelName
  )}:generateContent`;

  const response = await fetch(url, {
    method: 'POST',
    signal,
    headers: {
      'x-goog-api-key': apiKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      contents: [
        {
          role: 'user',
          parts: [{ text: prompt }],
        },
      ],
      generationConfig: {
        responseMimeType: 'application/json',
        temperature: 0.3,
      },
    }),
  });

  if (!response.ok) {
    const bodyText = await response.text();
    let detail = bodyText.slice(0, 400);
    try {
      const errJson = JSON.parse(bodyText) as { error?: { message?: string } };
      if (errJson.error?.message) {
        detail = errJson.error.message;
      }
    } catch {
      // Keep raw snippet
    }
    const err = new Error(
      `Gemini Developer API HTTP ${response.status} (${modelName}): ${detail}`
    );
    (err as Error & { status?: number }).status = response.status;
    throw err;
  }

  const payload = (await response.json()) as {
    candidates?: Array<{
      content?: {
        parts?: Array<{ text?: string }>;
      };
    }>;
  };

  const text =
    payload.candidates?.[0]?.content?.parts
      ?.map((p) => p.text ?? '')
      .join('') ?? '';

  if (!text.trim()) {
    throw new Error(`Gemini (${modelName}) returned empty text candidate`);
  }

  return JSON.parse(stripJsonFences(text));
}

export async function generateStructuredJson<T>(
  prompt: string,
  validate: (parsed: unknown) => T,
  fallbackFn: () => T
): Promise<GeminiCallResult<T>> {
  const apiKey = config.GEMINI_API_KEY;
  if (!apiKey) {
    console.warn(
      '[Gemini] GEMINI_API_KEY is not configured; using deterministic fallback generator.'
    );
    return { data: fallbackFn(), usedFallback: true, modelUsed: null };
  }

  const models = buildModelChain(config.GEMINI_MODEL);

  for (const modelName of models) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 25000);

    try {
      const rawJson = await callGeminiDeveloperApi(
        modelName,
        apiKey,
        prompt,
        controller.signal
      );
      const validated = validate(rawJson);
      console.log(`[Gemini] Success using live model=${modelName}`);
      return { data: validated, usedFallback: false, modelUsed: modelName };
    } catch (err) {
      const status = (err as Error & { status?: number }).status;
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`[Gemini] Model attempt failed: ${msg}`);

      // Retry next model in chain on 400, 404, 429, or schema/network errors
      if (
        status === 400 ||
        status === 404 ||
        status === 429 ||
        status === undefined ||
        status >= 500
      ) {
        continue;
      }
      // On 401/403 (bad key or revoked), abort chain immediately
      break;
    } finally {
      clearTimeout(timeout);
    }
  }

  console.warn(
    '[Gemini] All live model attempts failed; falling back to deterministic generator.'
  );
  return { data: fallbackFn(), usedFallback: true, modelUsed: null };
}
