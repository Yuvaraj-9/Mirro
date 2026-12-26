import { config } from '../config.js';
import { generateStructuredJson } from '../gemini.js';
import { fetchBoardObjects } from '../syncClient.js';
import { AiUserError, BoardObjectRecord } from '../types.js';

export interface CritiqueItem {
  objectId: string | null;
  severity: 'high' | 'medium' | 'suggestion';
  title: string;
  comment: string;
}

interface CritiqueGeminiSchema {
  summary: string;
  critiques: CritiqueItem[];
}

function buildFallbackCritique(
  objects: BoardObjectRecord[]
): CritiqueGeminiSchema {
  const nonFrames = objects.filter(
    (o) => o.type !== 'frame' && o.type !== 'connector'
  );
  const firstId = nonFrames[0]?.id ?? null;
  const dbNode = nonFrames.find((o) =>
    /db|database|postgres|cassandra|store|sql/i.test(o.text || '')
  );
  const cacheNode = nonFrames.find((o) =>
    /cache|redis|memcache/i.test(o.text || '')
  );
  const gwNode = nonFrames.find((o) =>
    /gateway|ingress|api|load|cdn/i.test(o.text || '')
  );

  const critiques: CritiqueItem[] = [
    {
      objectId: dbNode?.id ?? firstId,
      severity: 'high',
      title: 'Single Point of Failure & Replication',
      comment:
        'Ensure the primary persistence layer has multi-AZ read replicas, automated failover, and connection pooling (e.g., PgBouncer) to survive node loss and read spikes.',
    },
    {
      objectId: gwNode?.id ?? nonFrames[1]?.id ?? firstId,
      severity: 'medium',
      title: 'Edge Rate Limiting & Circuit Breakers',
      comment:
        'Add token-bucket rate limiting, request timeouts, and circuit breakers at the API ingress layer to prevent noisy neighbors or cascading failures downstream.',
    },
    {
      objectId: cacheNode?.id ?? nonFrames[2]?.id ?? firstId,
      severity: 'suggestion',
      title: 'Observability & Cache Stampede Protection',
      comment:
        'Consider adding distributed tracing (OpenTelemetry), P99 latency alerts, and single-flight/jittered TTLs on hot cache keys to avoid thundering-herd misses.',
    },
  ];

  return {
    summary:
      'Reviewed system components for resilience, horizontal scalability, and failure isolation.',
    critiques,
  };
}

async function postCommentToCoreApi(params: {
  boardId: string;
  userId: string;
  objectId: string | null;
  content: string;
}): Promise<Record<string, unknown>> {
  const url = `${config.CORE_API_URL}/api/internal/boards/${encodeURIComponent(
    params.boardId
  )}/comments`;

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'X-Internal-Secret': config.INTERNAL_API_SECRET,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      authorId: params.userId,
      objectId: params.objectId,
      content: params.content,
    }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(
      `Failed posting AI critique comment to Core API (${res.status}): ${text.slice(0, 240)}`
    );
  }

  return (await res.json()) as Record<string, unknown>;
}

export async function runCritiqueProcessor(params: {
  boardId: string;
  userId: string;
  jobId: string;
  onStage: (
    status: 'analyzing' | 'generating' | 'applying',
    progress: number,
    msg: string
  ) => Promise<void>;
}) {
  const { boardId, userId, onStage } = params;

  await onStage(
    'analyzing',
    25,
    'Inspecting diagram topology, services & data flows…'
  );
  const objects = await fetchBoardObjects(boardId);
  const meaningfulObjects = objects.filter(
    (o) =>
      o.type !== 'connector' &&
      typeof o.text === 'string' &&
      o.text.trim().length > 0
  );

  if (meaningfulObjects.length === 0) {
    throw new AiUserError(
      'Add a diagram or labeled notes to the board before running an architecture critique.'
    );
  }

  const validIds = new Set(objects.map((o) => o.id));
  const objectDigest = meaningfulObjects.slice(0, 80).map((o) => ({
    id: o.id,
    type: o.type,
    label: o.text.trim().slice(0, 120),
  }));
  const edgeDigest = objects
    .filter((o) => o.type === 'connector')
    .slice(0, 80)
    .map((e) => ({
      fromId: e.fromId,
      toId: e.toId,
      label: (e.text || '').trim().slice(0, 50),
    }));

  await onStage(
    'generating',
    55,
    'Running Principal Architect review with Gemini…'
  );

  const geminiPrompt = `You are a Principal Distributed Systems Architect reviewing a whiteboard architecture diagram.
Analyze the following nodes and directed edges for:
- Single points of failure (SPOF)
- Missing caching, rate limiting, or backpressure
- Data consistency & database scaling bottlenecks
- Observability, security, or fault-isolation gaps

Nodes:
${JSON.stringify(objectDigest)}

Edges:
${JSON.stringify(edgeDigest)}

Return ONLY valid JSON matching this exact schema:
{
  "summary": "Brief 1-2 sentence executive review",
  "critiques": [
    {
      "objectId": "<exact node id from Nodes above, or null if board-wide>",
      "severity": "high" | "medium" | "suggestion",
      "title": "Short finding title",
      "comment": "Specific, actionable engineering recommendation (1-3 sentences)"
    }
  ]
}
Guidelines:
- Produce 3 to 5 crisp, high-signal critiques.
- Anchor each critique to the most relevant exact node "id" from the Nodes list above whenever possible.`;

  const { data: review, usedFallback, modelUsed } =
    await generateStructuredJson(
      geminiPrompt,
      (parsed): CritiqueGeminiSchema => {
        const obj = parsed as Partial<CritiqueGeminiSchema>;
        if (!obj || !Array.isArray(obj.critiques) || obj.critiques.length === 0) {
          throw new Error('Invalid critique schema');
        }
        const normalized: CritiqueItem[] = obj.critiques
          .slice(0, 6)
          .map((c) => {
            const sev: 'high' | 'medium' | 'suggestion' =
              c.severity === 'high' ||
              c.severity === 'medium' ||
              c.severity === 'suggestion'
                ? c.severity
                : 'medium';
            const anchorId =
              typeof c.objectId === 'string' && validIds.has(c.objectId)
                ? c.objectId
                : null;
            return {
              objectId: anchorId,
              severity: sev,
              title: String(c.title || 'Architecture Finding').trim().slice(0, 100),
              comment: String(c.comment || '').trim().slice(0, 600),
            };
          })
          .filter((c) => c.comment.length > 0);

        if (normalized.length === 0) {
          throw new Error('No valid critiques returned');
        }
        return {
          summary: String(obj.summary || 'Architecture review complete.').trim(),
          critiques: normalized,
        };
      },
      () => buildFallbackCritique(objects)
    );

  await onStage(
    'applying',
    85,
    `Posting ${review.critiques.length} anchored review comments to the board…`
  );

  const createdCommentIds: string[] = [];
  for (const item of review.critiques) {
    const severityTag = item.severity.toUpperCase();
    const formatted = `[AI Architect · ${severityTag}] ${item.title}: ${item.comment}`;
    const created = await postCommentToCoreApi({
      boardId,
      userId,
      objectId: item.objectId,
      content: formatted,
    });
    if (typeof created.id === 'string') {
      createdCommentIds.push(created.id);
    }
  }

  return {
    summary: review.summary,
    commentCount: createdCommentIds.length,
    commentIds: createdCommentIds,
    critiques: review.critiques,
    usedFallback,
    modelUsed,
  };
}
