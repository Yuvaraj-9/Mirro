import { config } from './config';

export interface GeminiCallResult<T> {
  data: T;
  usedFallback: boolean;
}

function stripJsonFences(raw: string): string {
  const trimmed = raw.trim();
  const fenceMatch = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  return fenceMatch ? fenceMatch[1].trim() : trimmed;
}

async function callGeminiEndpoint(
  url: string,
  apiKey: string,
  prompt: string,
  signal: AbortSignal,
  useBearer = false
): Promise<unknown> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (useBearer) {
    headers['Authorization'] = `Bearer ${apiKey}`;
  } else {
    headers['x-goog-api-key'] = apiKey;
  }

  const response = await fetch(url, {
    method: 'POST',
    signal,
    headers,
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
    const err = new Error(
      `Gemini HTTP ${response.status}: ${bodyText.slice(0, 300)}`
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
    throw new Error('Gemini returned empty text candidate');
  }

  return JSON.parse(stripJsonFences(text));
}

export async function generateStructuredJson<T>(
  prompt: string,
  validate: (parsed: unknown) => T,
  fallbackFn: () => T
): Promise<GeminiCallResult<T>> {
  const apiKey = config.GEMINI_API_KEY;
  const model = config.GEMINI_MODEL;

  if (!apiKey) {
    console.warn(
      '[Gemini] GEMINI_API_KEY is not configured; using deterministic fallback generator.'
    );
    return { data: fallbackFn(), usedFallback: true };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 25000);

  const baseGenUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent`;
  const primaryUrl = `${baseGenUrl}?key=${encodeURIComponent(apiKey)}`;

  try {
    let rawJson: unknown;
    try {
      rawJson = await callGeminiEndpoint(
        primaryUrl,
        apiKey,
        prompt,
        controller.signal,
        false
      );
    } catch (primaryErr) {
      // Support Google Cloud / Gemini Auth Keys (AQ.*) via Bearer or Vertex Express endpoint
      if (apiKey.startsWith('AQ.')) {
        try {
          rawJson = await callGeminiEndpoint(
            baseGenUrl,
            apiKey,
            prompt,
            controller.signal,
            true
          );
        } catch {
          const vertexExpressUrl = `https://aiplatform.googleapis.com/v1/publishers/google/models/${encodeURIComponent(
            model
          )}:generateContent?key=${encodeURIComponent(apiKey)}`;
          rawJson = await callGeminiEndpoint(
            vertexExpressUrl,
            apiKey,
            prompt,
            controller.signal,
            false
          );
        }
      } else {
        throw primaryErr;
      }
    }

    const validated = validate(rawJson);
    return { data: validated, usedFallback: false };
  } catch (err) {
    console.warn(
      '[Gemini] API call or schema validation failed; falling back to deterministic generator:',
      err instanceof Error ? err.message : err
    );
    return { data: fallbackFn(), usedFallback: true };
  } finally {
    clearTimeout(timeout);
  }
}
