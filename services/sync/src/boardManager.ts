import { WebSocket } from 'ws';
import * as Y from 'yjs';
import * as awarenessProtocol from 'y-protocols/awareness';
import { config } from './config.js';
import { PersistenceService } from './persistence.js';
import { RedisSyncBus } from './redisBus.js';
import {
  encodeAiBatch,
  encodeAwarenessMessage,
  encodeBoardEvent,
  encodeSyncUpdate,
} from './protocol.js';
import type { BoardRole } from './schema.js';

export interface ClientMetadata {
  userId: string;
  name: string;
  email: string;
  role: BoardRole;
}

export interface TrackedWebSocket extends WebSocket {
  controlledAwarenessIds?: Set<number>;
}

export class BoardRoom {
  public readonly boardId: string;
  public readonly doc: Y.Doc;
  public readonly awareness: awarenessProtocol.Awareness;
  public readonly clients = new Map<WebSocket, ClientMetadata>();
  public readonly controlledClientIds = new Map<WebSocket, Set<number>>();

  public latestSeq = 0;
  public pendingUpdateCount = 0;
  public idleTimer: NodeJS.Timeout | null = null;
  public isDestroyed = false;

  private writeChain: Promise<void> = Promise.resolve();

  constructor(boardId: string) {
    this.boardId = boardId;
    this.doc = new Y.Doc();
    this.awareness = new awarenessProtocol.Awareness(this.doc);
    this.awareness.setLocalState(null);
  }

  enqueueWrite(task: () => Promise<void>): Promise<void> {
    const next = this.writeChain.then(task).catch((err) => {
      console.error(`[BoardRoom:${this.boardId}] Persistence error:`, err);
    });
    this.writeChain = next;
    return next;
  }

  waitForPendingWrites(): Promise<void> {
    return this.writeChain;
  }
}

export class BoardManager {
  public readonly rooms = new Map<string, BoardRoom>();
  private readonly loadingPromises = new Map<string, Promise<BoardRoom>>();
  private readonly closingPromises = new Map<string, Promise<void>>();

  private readonly persistence: PersistenceService;
  private readonly redisBus: RedisSyncBus;

  constructor(persistence: PersistenceService, redisBus: RedisSyncBus) {
    this.persistence = persistence;
    this.redisBus = redisBus;
  }

  async getOrLoadRoom(boardId: string): Promise<BoardRoom> {
    const closing = this.closingPromises.get(boardId);
    if (closing) {
      await closing;
    }

    const existing = this.rooms.get(boardId);
    if (existing && !existing.isDestroyed) {
      this.cancelIdleTimer(existing);
      if (existing.clients.size === 0) {
        this.scheduleIdleTimer(existing);
      }
      return existing;
    }

    const inflight = this.loadingPromises.get(boardId);
    if (inflight) {
      const room = await inflight;
      this.cancelIdleTimer(room);
      if (room.clients.size === 0) {
        this.scheduleIdleTimer(room);
      }
      return room;
    }

    const loadPromise = this.loadRoomInternal(boardId);
    this.loadingPromises.set(boardId, loadPromise);

    try {
      const room = await loadPromise;
      if (room.clients.size === 0) {
        this.scheduleIdleTimer(room);
      }
      return room;
    } finally {
      this.loadingPromises.delete(boardId);
    }
  }

  broadcastAiBatch(
    room: BoardRoom,
    update: Uint8Array,
    fromRedis = false
  ): void {
    if (!room.isDestroyed && room.clients.size > 0) {
      const wireFrame = encodeAiBatch(update);
      for (const ws of room.clients.keys()) {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(wireFrame);
        }
      }
    }

    if (!fromRedis) {
      this.redisBus.publishUpdate(room.boardId, update, true);
    }
  }

  broadcastBoardEvent(
    boardId: string,
    eventPayload: Record<string, unknown>,
    fromRedis = false
  ): void {
    const room = this.rooms.get(boardId);
    if (room && !room.isDestroyed && room.clients.size > 0) {
      const wireFrame = encodeBoardEvent(eventPayload);
      for (const ws of room.clients.keys()) {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(wireFrame);
        }
      }
    }

    if (!fromRedis) {
      this.redisBus.publishEvent(boardId, eventPayload);
    }
  }

  async compactRoomNow(room: BoardRoom): Promise<void> {
    await room.enqueueWrite(async () => {
      if (room.latestSeq > 0) {
        const snapshotState = Y.encodeStateAsUpdate(room.doc);
        const compactedUpToSeq = room.latestSeq;
        await this.persistence.compactSnapshot(
          room.boardId,
          snapshotState,
          compactedUpToSeq
        );
        room.pendingUpdateCount = 0;
      }
    });
  }

  private async loadRoomInternal(boardId: string): Promise<BoardRoom> {
    const room = new BoardRoom(boardId);

    // 1. Load snapshot + incremental updates from PostgreSQL
    const loadedState = await this.persistence.loadBoardIntoDoc(
      boardId,
      room.doc
    );
    room.latestSeq = loadedState.latestSeq;
    room.pendingUpdateCount = loadedState.pendingUpdateCount;

    // 2. Wire Y.Doc update handler for local WS broadcast + Redis Pub/Sub + Postgres persistence
    room.doc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin === 'db-load') {
        return;
      }

      if (origin === 'redis-remote-ai') {
        // Remote instance applied an AI batch: relay on channel 100 locally, skip DB double-write
        this.broadcastAiBatch(room, update, true);
        return;
      }

      if (origin === 'ai-facilitator') {
        // Local AI transaction: broadcast on MESSAGE_AI_BATCH = 100 (NOT MESSAGE_SYNC = 0!)
        this.broadcastAiBatch(room, update, false);
      } else {
        // Standard CRDT update: broadcast binary MESSAGE_SYNC = 0 to local peers (except sender)
        const wireMsg = encodeSyncUpdate(update);
        for (const ws of room.clients.keys()) {
          if (ws !== origin && ws.readyState === WebSocket.OPEN) {
            ws.send(wireMsg);
          }
        }

        if (origin === 'redis-remote') {
          return;
        }

        this.redisBus.publishUpdate(boardId, update, false);
      }

      // Enqueue serialized PostgreSQL persistence & threshold compaction (including AI batches!)
      const updateCopy = new Uint8Array(update);
      void room.enqueueWrite(async () => {
        const seq = await this.persistence.appendUpdate(boardId, updateCopy);
        room.latestSeq = seq;
        room.pendingUpdateCount += 1;

        if (room.pendingUpdateCount >= config.COMPACTION_THRESHOLD) {
          const snapshotState = Y.encodeStateAsUpdate(room.doc);
          const compactedUpToSeq = room.latestSeq;
          await this.persistence.compactSnapshot(
            boardId,
            snapshotState,
            compactedUpToSeq
          );
          room.pendingUpdateCount = 0;
        }
      });
    });

    // 3. Wire Awareness handler
    room.awareness.on(
      'update',
      (
        {
          added,
          updated,
          removed,
        }: { added: number[]; updated: number[]; removed: number[] },
        origin: unknown
      ) => {
        const changedClients = added.concat(updated, removed);
        if (changedClients.length === 0) return;

        if (origin && room.clients.has(origin as WebSocket)) {
          const trackedWs = origin as TrackedWebSocket;
          let controlled =
            trackedWs.controlledAwarenessIds ??
            room.controlledClientIds.get(trackedWs);
          if (!controlled) {
            controlled = new Set<number>();
            trackedWs.controlledAwarenessIds = controlled;
            room.controlledClientIds.set(trackedWs, controlled);
          }
          for (const id of added) controlled.add(id);
          for (const id of updated) controlled.add(id);
          for (const id of removed) controlled.delete(id);
        }

        const wireAwareness = encodeAwarenessMessage(
          room.awareness,
          changedClients
        );
        for (const ws of room.clients.keys()) {
          if (ws !== origin && ws.readyState === WebSocket.OPEN) {
            ws.send(wireAwareness);
          }
        }

        if (origin !== 'redis-remote') {
          const rawAwareness = awarenessProtocol.encodeAwarenessUpdate(
            room.awareness,
            changedClients
          );
          this.redisBus.publishAwareness(boardId, rawAwareness);
        }
      }
    );

    // 4. Subscribe to Redis cross-instance channels (updates, awareness, events)
    await this.redisBus.subscribeBoard(
      boardId,
      (remoteUpdate, isAiBatch) => {
        if (!room.isDestroyed) {
          Y.applyUpdate(
            room.doc,
            remoteUpdate,
            isAiBatch ? 'redis-remote-ai' : 'redis-remote'
          );
        }
      },
      (remoteAwareness) => {
        if (!room.isDestroyed) {
          awarenessProtocol.applyAwarenessUpdate(
            room.awareness,
            remoteAwareness,
            'redis-remote'
          );
        }
      },
      (remoteEventPayload) => {
        if (!room.isDestroyed) {
          this.broadcastBoardEvent(boardId, remoteEventPayload, true);
        }
      }
    );

    this.rooms.set(boardId, room);
    return room;
  }

  addClient(room: BoardRoom, ws: WebSocket, meta: ClientMetadata): void {
    this.cancelIdleTimer(room);
    const trackedWs = ws as TrackedWebSocket;
    const controlled = new Set<number>();
    trackedWs.controlledAwarenessIds = controlled;
    room.clients.set(ws, meta);
    room.controlledClientIds.set(ws, controlled);
  }

  removeClient(room: BoardRoom, ws: WebSocket): void {
    const trackedWs = ws as TrackedWebSocket;
    const controlled =
      trackedWs.controlledAwarenessIds ?? room.controlledClientIds.get(ws);
    if (controlled && controlled.size > 0) {
      awarenessProtocol.removeAwarenessStates(
        room.awareness,
        Array.from(controlled),
        'ws-disconnect'
      );
      controlled.clear();
    }
    delete trackedWs.controlledAwarenessIds;
    room.controlledClientIds.delete(ws);
    room.clients.delete(ws);

    if (room.clients.size === 0 && !room.isDestroyed) {
      this.scheduleIdleTimer(room);
    }
  }

  private cancelIdleTimer(room: BoardRoom): void {
    if (room.idleTimer) {
      clearTimeout(room.idleTimer);
      room.idleTimer = null;
    }
  }

  private scheduleIdleTimer(room: BoardRoom): void {
    this.cancelIdleTimer(room);
    room.idleTimer = setTimeout(() => {
      if (room.clients.size === 0 && !room.isDestroyed) {
        void this.evictRoom(room);
      }
    }, config.IDLE_EVICTION_MS);
  }

  private async evictRoom(room: BoardRoom): Promise<void> {
    if (room.isDestroyed || room.clients.size > 0) return;

    room.isDestroyed = true;
    this.cancelIdleTimer(room);
    this.rooms.delete(room.boardId);

    const evictionPromise = (async () => {
      try {
        await room.waitForPendingWrites();
        if (room.pendingUpdateCount > 0 && room.latestSeq > 0) {
          const snapshotState = Y.encodeStateAsUpdate(room.doc);
          await this.persistence.compactSnapshot(
            room.boardId,
            snapshotState,
            room.latestSeq
          );
          room.pendingUpdateCount = 0;
        }
      } catch (err) {
        console.error(
          `[BoardManager] Error compacting during eviction of ${room.boardId}:`,
          err
        );
      } finally {
        await this.redisBus.unsubscribeBoard(room.boardId).catch(() => {});
        room.awareness.destroy();
        room.doc.destroy();
      }
    })();

    this.closingPromises.set(room.boardId, evictionPromise);
    try {
      await evictionPromise;
    } finally {
      this.closingPromises.delete(room.boardId);
    }
  }

  async shutdownAll(): Promise<void> {
    const activeRooms = Array.from(this.rooms.values());
    await Promise.allSettled(
      activeRooms.map(async (room) => {
        for (const ws of room.clients.keys()) {
          ws.close();
        }
        room.clients.clear();
        await this.evictRoom(room);
      })
    );
  }
}
