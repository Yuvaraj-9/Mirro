import { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import { config } from './config.js';
import { broadcastSyncEvent } from './syncClient.js';
import type { AiAction, AiJobData, AiJobStatus } from './types.js';

export const AI_QUEUE_NAME = 'mirro-ai-jobs';

export const queueRedisConnection = new Redis(config.REDIS_URL, {
  maxRetriesPerRequest: null,
});

export const aiQueue = new Queue<AiJobData>(AI_QUEUE_NAME, {
  connection: queueRedisConnection,
  defaultJobOptions: {
    removeOnComplete: { count: 200 },
    removeOnFail: { count: 200 },
  },
});

export async function emitJobProgressEvent(params: {
  boardId: string;
  jobId: string;
  action: AiAction;
  status: AiJobStatus;
  progress: number;
  message: string;
  extra?: Record<string, unknown>;
}): Promise<void> {
  const { boardId, jobId, action, status, progress, message, extra } = params;
  await broadcastSyncEvent(boardId, {
    type: 'AI_JOB_PROGRESS',
    boardId,
    jobId,
    action,
    status,
    progress,
    message,
    ...(extra ?? {}),
    timestamp: Date.now(),
  });
}
