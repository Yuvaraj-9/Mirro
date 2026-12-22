import { Redis } from 'ioredis';
import { config } from './config';

interface RedisEnvelope {
  instanceId: string;
  data: string; // base64-encoded binary payload
}

type ChannelHandler = (payload: Uint8Array) => void;

export class RedisSyncBus {
  private readonly pub: Redis;
  private readonly sub: Redis;
  private readonly updateHandlers = new Map<string, ChannelHandler>();
  private readonly awarenessHandlers = new Map<string, ChannelHandler>();

  constructor() {
    this.pub = new Redis(config.REDIS_URL, { maxRetriesPerRequest: null });
    this.sub = new Redis(config.REDIS_URL, { maxRetriesPerRequest: null });

    this.sub.on('message', (channel: string, rawMessage: string) => {
      try {
        const envelope = JSON.parse(rawMessage) as RedisEnvelope;
        if (!envelope || envelope.instanceId === config.INSTANCE_ID) {
          return;
        }
        const bytes = new Uint8Array(Buffer.from(envelope.data, 'base64'));

        // Channel format: mirro:board:<boardId>:updates | mirro:board:<boardId>:awareness
        const match = /^mirro:board:([^:]+):(updates|awareness)$/.exec(channel);
        if (!match) return;
        const [, boardId, kind] = match;

        if (kind === 'updates') {
          this.updateHandlers.get(boardId)?.(bytes);
        } else if (kind === 'awareness') {
          this.awarenessHandlers.get(boardId)?.(bytes);
        }
      } catch (err) {
        console.error('[RedisSyncBus] Failed to parse message on channel', channel, err);
      }
    });
  }

  private updatesChannel(boardId: string): string {
    return `mirro:board:${boardId}:updates`;
  }

  private awarenessChannel(boardId: string): string {
    return `mirro:board:${boardId}:awareness`;
  }

  async subscribeBoard(
    boardId: string,
    onRemoteUpdate: ChannelHandler,
    onRemoteAwareness: ChannelHandler
  ): Promise<void> {
    this.updateHandlers.set(boardId, onRemoteUpdate);
    this.awarenessHandlers.set(boardId, onRemoteAwareness);
    await this.sub.subscribe(
      this.updatesChannel(boardId),
      this.awarenessChannel(boardId)
    );
  }

  async unsubscribeBoard(boardId: string): Promise<void> {
    this.updateHandlers.delete(boardId);
    this.awarenessHandlers.delete(boardId);
    await this.sub.unsubscribe(
      this.updatesChannel(boardId),
      this.awarenessChannel(boardId)
    );
  }

  publishUpdate(boardId: string, update: Uint8Array): void {
    const envelope: RedisEnvelope = {
      instanceId: config.INSTANCE_ID,
      data: Buffer.from(update).toString('base64'),
    };
    this.pub
      .publish(this.updatesChannel(boardId), JSON.stringify(envelope))
      .catch((err) => {
        console.error('[RedisSyncBus] Failed to publish update', err);
      });
  }

  publishAwareness(boardId: string, awarenessUpdate: Uint8Array): void {
    const envelope: RedisEnvelope = {
      instanceId: config.INSTANCE_ID,
      data: Buffer.from(awarenessUpdate).toString('base64'),
    };
    this.pub
      .publish(this.awarenessChannel(boardId), JSON.stringify(envelope))
      .catch((err) => {
        console.error('[RedisSyncBus] Failed to publish awareness', err);
      });
  }

  async close(): Promise<void> {
    await Promise.allSettled([this.sub.quit(), this.pub.quit()]);
  }
}
