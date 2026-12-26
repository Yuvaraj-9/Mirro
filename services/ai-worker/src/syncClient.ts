import { config } from './config.js';
import type { BoardObjectRecord } from './types.js';

export interface AiApplyRequest {
  creates?: Array<Record<string, unknown>>;
  updates?: Array<{ id: string; changes: Record<string, unknown> }>;
  deletes?: string[];
  meta?: Record<string, unknown>;
}

export interface AiApplyResponse {
  applied: boolean;
  createdIds: string[];
  updatedIds: string[];
  deletedIds: string[];
}

export async function fetchBoardObjects(
  boardId: string
): Promise<BoardObjectRecord[]> {
  const res = await fetch(
    `${config.SYNC_SERVER_INTERNAL_URL}/internal/boards/${encodeURIComponent(
      boardId
    )}/objects`,
    {
      method: 'GET',
      headers: {
        'X-Internal-Secret': config.INTERNAL_API_SECRET,
        Accept: 'application/json',
      },
    }
  );

  if (!res.ok) {
    const text = await res.text();
    throw new Error(
      `Failed fetching objects from sync server (${res.status}): ${text}`
    );
  }

  const body = (await res.json()) as { objects?: BoardObjectRecord[] };
  return Array.isArray(body.objects) ? body.objects : [];
}

export async function applyAiBatchToSync(
  boardId: string,
  batch: AiApplyRequest
): Promise<AiApplyResponse> {
  const res = await fetch(
    `${config.SYNC_SERVER_INTERNAL_URL}/internal/boards/${encodeURIComponent(
      boardId
    )}/ai-apply`,
    {
      method: 'POST',
      headers: {
        'X-Internal-Secret': config.INTERNAL_API_SECRET,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(batch),
    }
  );

  if (!res.ok) {
    const text = await res.text();
    throw new Error(
      `Failed applying AI batch to sync server (${res.status}): ${text}`
    );
  }

  return (await res.json()) as AiApplyResponse;
}

export async function broadcastSyncEvent(
  boardId: string,
  eventPayload: Record<string, unknown>
): Promise<void> {
  try {
    await fetch(
      `${config.SYNC_SERVER_INTERNAL_URL}/internal/boards/${encodeURIComponent(
        boardId
      )}/events`,
      {
        method: 'POST',
        headers: {
          'X-Internal-Secret': config.INTERNAL_API_SECRET,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(eventPayload),
      }
    );
  } catch (err) {
    console.warn('[syncClient] Non-fatal: failed broadcasting board event', err);
  }
}
