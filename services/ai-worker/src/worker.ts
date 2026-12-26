import { Job, Worker } from 'bullmq';
import { Redis } from 'ioredis';
import { config } from './config.js';
import { AI_QUEUE_NAME, emitJobProgressEvent } from './queue.js';
import { runClusterProcessor } from './processors/cluster.js';
import { runDiagramProcessor } from './processors/diagram.js';
import { runSummarizeProcessor } from './processors/summarize.js';
import { runCritiqueProcessor } from './processors/critique.js';
import type { AiJobData, AiJobProgressPayload, AiJobStatus } from './types.js';

export const workerRedisConnection = new Redis(config.REDIS_URL, {
  maxRetriesPerRequest: null,
});

export function startAiWorker(): Worker<AiJobData> {
  const worker = new Worker<AiJobData>(
    AI_QUEUE_NAME,
    async (job: Job<AiJobData>) => {
      const jobId = String(job.id);
      const { boardId, userId, action, payload } = job.data;

      const reportStage = async (
        status: AiJobStatus,
        progress: number,
        message: string,
        extra?: Record<string, unknown>
      ) => {
        const progressData: AiJobProgressPayload = {
          status,
          progress,
          message,
        };
        await job.updateProgress(progressData);
        await emitJobProgressEvent({
          boardId,
          jobId,
          action,
          status,
          progress,
          message,
          extra,
        });
      };

      try {
        let result: Record<string, unknown>;

        if (action === 'cluster') {
          result = await runClusterProcessor({
            boardId,
            userId,
            jobId,
            payload: payload ?? {},
            onStage: (s, p, m) => reportStage(s, p, m),
          });
        } else if (action === 'diagram') {
          result = await runDiagramProcessor({
            boardId,
            userId,
            jobId,
            payload: payload ?? {},
            onStage: (s, p, m) => reportStage(s, p, m),
          });
        } else if (action === 'summarize') {
          result = await runSummarizeProcessor({
            boardId,
            userId,
            jobId,
            onStage: (s, p, m) => reportStage(s, p, m),
          });
        } else if (action === 'critique') {
          result = await runCritiqueProcessor({
            boardId,
            userId,
            jobId,
            onStage: (s, p, m) => reportStage(s, p, m),
          });
        } else {
          throw new Error(`Unsupported AI action: ${String(action)}`);
        }

        await reportStage('completed', 100, 'Completed!', { ...result, result });
        return result;
      } catch (err) {
        const errMsg =
          err instanceof Error ? err.message : 'AI job execution failed';
        await reportStage('failed', 100, errMsg, { error: errMsg });
        throw err;
      }
    },
    {
      connection: workerRedisConnection,
      concurrency: 4,
    }
  );

  worker.on('failed', (job, err) => {
    console.warn(`[AiWorker] Job ${job?.id} failed:`, err.message);
  });

  return worker;
}
