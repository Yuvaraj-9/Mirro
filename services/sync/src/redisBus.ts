import { Redis } from 'ioredis';
import { config } from './config.js';

interface BinaryRedisEnvelope {
  instanceId: string;
  data?: string;
  updateBase64?: string;
  isAiBatch?: boolean;
}

interface EventRedisEnvelope {
  instanceId: string;
  payload: Record<string, unknown>;
}

type UpdateChannelHandler = (payload: Uint8Array, isAiBatch: boolean) => void;
type BinaryChannelHandler = (payload: Uint8Array) => void;
type EventChannelHandler = (payload: Record<string, unknown>) => void;

export class RedisSyncBus {
  private readonly pub: Redis;
  private readonly sub: Redis;
  private readonly updateHandlers = new Map<string, UpdateChannelHandler>();
  private readonly awarenessHandlers = new Map<string, BinaryChannelHandler>();
  private readonly eventHandlers = new Map<string, EventChannelHandler>();

  constructor() {
    this.pub = new Redis(config.REDIS_URL, { maxRetriesPerRequest: null });
    this.sub = new Redis(config.REDIS_URL, { maxRetriesPerRequest: null });

    this.sub.on('message', (channel: string, rawMessage: string) => {
      try {
        const match = /^mirro:board:([^:]+):(updates|awareness|events)$/.exec(
          channel
        );
        if (!match) return;
        const [, boardId, kind] = match;

        if (kind === 'events') {
          const envelope = JSON.parse(rawMessage) as EventRedisEnvelope;
          if (!envelope || envelope.instanceId === config.INSTANCE_ID) {
            return;
          }
          if (envelope.payload && typeof envelope.payload === 'object') {
            this.eventHandlers.get(boardId)?.(envelope.payload);
          }
          return;
        }

        const envelope = JSON.parse(rawMessage) as BinaryRedisEnvelope;
        if (!envelope || envelope.instanceId === config.INSTANCE_ID) {
          return;
        }
        const b64 = envelope.updateBase64 ?? envelope.data ?? '';
        if (!b64) return;
        const bytes = new Uint8Array(Buffer.from(b64, 'base64'));

        if (kind === 'updates') {
          this.updateHandlers.get(boardId)?.(bytes, Boolean(envelope.isAiBatch));
        } else if (kind === 'awareness') {
          this.awarenessHandlers.get(boardId)?.(bytes);
        }
      } catch (err) {
        console.error(
          '[RedisSyncBus] Failed to parse message on channel',
          channel,
          err
        );
      }
    });
  }

  private updatesChannel(boardId: string): string {
    return `mirro:board:${boardId}:updates`;
  }

  private awarenessChannel(boardId: string): string {
    return `mirro:board:${boardId}:awareness`;
  }

  private eventsChannel(boardId: string): string {
    return `mirro:board:${boardId}:events`;
  }

  async subscribeBoard(
    boardId: string,
    onRemoteUpdate: UpdateChannelHandler,
    onRemoteAwareness: BinaryChannelHandler,
    onRemoteEvent: EventChannelHandler
  ): Promise<void> {
    this.updateHandlers.set(boardId, onRemoteUpdate);
    this.awarenessHandlers.set(boardId, onRemoteAwareness);
    this.eventHandlers.set(boardId, onRemoteEvent);
    await this.sub.subscribe(
      this.updatesChannel(boardId),
      this.awarenessChannel(boardId),
      this.eventsChannel(boardId)
    );
  }

  async unsubscribeBoard(boardId: string): Promise<void> {
    this.updateHandlers.delete(boardId);
    this.awarenessHandlers.delete(boardId);
    this.eventHandlers.delete(boardId);
    await this.sub.unsubscribe(
      this.updatesChannel(boardId),
      this.awarenessChannel(boardId),
      this.eventsChannel(boardId)
    );
  }

  publishUpdate(boardId: string, update: Uint8Array, isAiBatch = false): void {
    const b64 = Buffer.from(update).toString('base64');
    const envelope: BinaryRedisEnvelope = {
      instanceId: config.INSTANCE_ID,
      data: b64,
      updateBase64: b64,
      isAiBatch,
    };
    this.pub
      .publish(this.updatesChannel(boardId), JSON.stringify(envelope))
      .catch((err) => {
        console.error('[RedisSyncBus] Failed to publish update', err);
      });
  }

  publishAwareness(boardId: string, awarenessUpdate: Uint8Array): void {
    const envelope: BinaryRedisEnvelope = {
      instanceId: config.INSTANCE_ID,
      data: Buffer.from(awarenessUpdate).toString('base64'),
    };
    this.pub
      .publish(this.awarenessChannel(boardId), JSON.stringify(envelope))
      .catch((err) => {
        console.error('[RedisSyncBus] Failed to publish awareness', err);
      });
  }

  publishEvent(boardId: string, payload: Record<string, unknown>): void {
    const envelope: EventRedisEnvelope = {
      instanceId: config.INSTANCE_ID,
      payload,
    };
    this.pub
      .publish(this.eventsChannel(boardId), JSON.stringify(envelope))
      .catch((err) => {
        console.error('[RedisSyncBus] Failed to publish board event', err);
      });
  }

  async close(): Promise<void> {
    await Promise.allSettled([this.sub.quit(), this.pub.quit()]);
  }
}
