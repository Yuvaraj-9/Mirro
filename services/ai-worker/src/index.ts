import crypto from 'node:crypto';
import express, { Request, Response, NextFunction } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { config } from './config.js';
import { aiQueue, emitJobProgressEvent, queueRedisConnection } from './queue.js';
import { startAiWorker, workerRedisConnection } from './worker.js';
import type {
  AiAction,
  AiJobProgressPayload,
  AiJobStatus,
} from './types.js';

const VALID_ACTIONS: readonly AiAction[] = [
  'cluster',
  'diagram',
  'summarize',
  'critique',
];

function verifyInternalSecret(provided: string | undefined): boolean {
  if (!provided) return false;
  const expectedBuf = Buffer.from(config.INTERNAL_API_SECRET, 'utf8');
  const providedBuf = Buffer.from(provided, 'utf8');
  if (expectedBuf.length !== providedBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

function requireInternalSecret(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  if (!verifyInternalSecret(req.header('X-Internal-Secret'))) {
    res
      .status(401)
      .json({ error: 'Invalid or missing X-Internal-Secret', status: 401 });
    return;
  }
  next();
}

const app = express();
app.use(express.json({ limit: '5mb' }));

// Public health endpoint
app.get('/health', (_req: Request, res: Response) => {
  res.json({
    status: 'ok',
    service: 'ai-worker',
    geminiConfigured: Boolean(config.GEMINI_API_KEY),
    model: config.GEMINI_MODEL,
  });
});

app.use('/internal', requireInternalSecret);

// POST /internal/ai/jobs
app.post('/internal/ai/jobs', async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as {
    boardId?: unknown;
    userId?: unknown;
    userName?: unknown;
    action?: unknown;
    payload?: Record<string, unknown>;
  };

  if (typeof body.boardId !== 'string' || !body.boardId.trim()) {
    res.status(400).json({ error: 'boardId is required', status: 400 });
    return;
  }
  if (
    typeof body.action !== 'string' ||
    !(VALID_ACTIONS as readonly string[]).includes(body.action)
  ) {
    res.status(400).json({
      error: 'action must be cluster, diagram, summarize, or critique',
      status: 400,
    });
    return;
  }

  const action = body.action as AiAction;
  const boardId = body.boardId.trim();
  const userId =
    typeof body.userId === 'string' && body.userId.trim()
      ? body.userId.trim()
      : 'system';
  const userName =
    typeof body.userName === 'string' && body.userName.trim()
      ? body.userName.trim()
      : 'Collaborator';
  const jobId = uuidv4();

  try {
    const job = await aiQueue.add(
      action,
      {
        boardId,
        userId,
        userName,
        action,
        payload: body.payload ?? {},
      },
      { jobId }
    );

    const initialProgress: AiJobProgressPayload = {
      status: 'queued',
      progress: 10,
      message: 'Queued AI facilitator job…',
    };
    await job.updateProgress(initialProgress).catch(() => {});

    void emitJobProgressEvent({
      boardId,
      jobId,
      action,
      status: 'queued',
      progress: 10,
      message: 'Queued AI facilitator job…',
    });

    res.status(202).json({
      jobId,
      status: 'queued',
      action,
    });
  } catch (err) {
    console.error('[AiWorker] Failed enqueuing job:', err);
    res.status(500).json({ error: 'Failed to enqueue AI job', status: 500 });
  }
});

// GET /internal/ai/jobs/:jobId
app.get('/internal/ai/jobs/:jobId', async (req: Request, res: Response) => {
  const { jobId } = req.params;
  try {
    const job = await aiQueue.getJob(jobId);
    if (!job) {
      res.status(404).json({ error: 'AI job not found', status: 404 });
      return;
    }

    const bullState = await job.getState();
    const rawProgress = job.progress as Partial<AiJobProgressPayload> | number;

    let status: AiJobStatus = 'queued';
    let progress = 10;
    let message = 'Queued…';

    if (typeof rawProgress === 'object' && rawProgress !== null) {
      if (
        rawProgress.status &&
        rawProgress.status !== 'completed' &&
        rawProgress.status !== 'failed'
      ) {
        status = rawProgress.status;
      }
      if (typeof rawProgress.progress === 'number') {
        progress = Math.min(95, rawProgress.progress);
      }
      if (rawProgress.message) message = rawProgress.message;
    } else if (typeof rawProgress === 'number') {
      progress = Math.min(95, rawProgress);
    }

    if (bullState === 'completed') {
      status = 'completed';
      progress = 100;
      message = 'Completed!';
    } else if (bullState === 'failed') {
      status = 'failed';
      progress = 100;
      message = job.failedReason || 'Failed';
    }

    res.status(200).json({
      jobId: String(job.id),
      boardId: job.data.boardId,
      action: job.data.action,
      status,
      progress,
      message,
      result: job.returnvalue ?? null,
      error: bullState === 'failed' ? job.failedReason ?? 'Job failed' : null,
    });
  } catch (err) {
    console.error('[AiWorker] Failed reading job status:', err);
    res.status(500).json({ error: 'Failed to fetch AI job', status: 500 });
  }
});

async function bootstrap(): Promise<void> {
  await queueRedisConnection.ping();
  const worker = startAiWorker();

  const server = app.listen(config.PORT, () => {
    console.log(
      `[Mirro AI Worker] Listening on port ${config.PORT} (queue=mirro-ai-jobs, geminiConfigured=${Boolean(
        config.GEMINI_API_KEY
      )}, model=${config.GEMINI_MODEL})`
    );
  });

  const shutdown = async (signal: string) => {
    console.log(`[Mirro AI Worker] Received ${signal}, shutting down...`);
    server.close();
    await worker.close();
    await aiQueue.close();
    await Promise.allSettled([
      workerRedisConnection.quit(),
      queueRedisConnection.quit(),
    ]);
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

bootstrap().catch((err) => {
  console.error('[Mirro AI Worker] Startup failed:', err);
  process.exit(1);
});
