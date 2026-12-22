import http from 'node:http';
import express, { Request, Response, NextFunction } from 'express';
import { WebSocketServer, WebSocket, RawData } from 'ws';
import * as syncProtocol from 'y-protocols/sync';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';

import { config } from './config';
import { PersistenceService } from './persistence';
import { RedisSyncBus } from './redisBus';
import { BoardManager, BoardRoom, ClientMetadata } from './boardManager';
import {
  authenticateUpgrade,
  isValidUuid,
  verifyInternalSecret,
} from './auth';
import {
  encodeAwarenessMessage,
  encodeSyncStep1,
  MESSAGE_AI_BATCH,
  MESSAGE_AWARENESS,
  MESSAGE_SYNC,
} from './protocol';
import {
  buildYObjectFromPayload,
  getObjectsMap,
  isValidObjectType,
  serializeYObject,
  VALID_OBJECT_TYPES,
} from './schema';

const persistence = new PersistenceService();
const redisBus = new RedisSyncBus();
const boardManager = new BoardManager(persistence, redisBus);

const app = express();
app.use(express.json({ limit: '2mb' }));

// Public health check
app.get('/health', (_req: Request, res: Response) => {
  res.json({
    status: 'ok',
    instanceId: config.INSTANCE_ID,
    activeRooms: boardManager.rooms.size,
  });
});

// Middleware protecting /internal/* routes with X-Internal-Secret
function requireInternalSecret(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const provided = req.header('X-Internal-Secret');
  if (!verifyInternalSecret(provided)) {
    res.status(401).json({ error: 'Invalid or missing X-Internal-Secret', status: 401 });
    return;
  }
  next();
}

app.use('/internal', requireInternalSecret);

// GET /internal/boards/:boardId/objects
app.get(
  '/internal/boards/:boardId/objects',
  async (req: Request, res: Response) => {
    const { boardId } = req.params;
    if (!isValidUuid(boardId)) {
      res.status(400).json({ error: 'Invalid boardId UUID', status: 400 });
      return;
    }

    try {
      const room = await boardManager.getOrLoadRoom(boardId);
      const yObjects = getObjectsMap(room.doc);
      const objects: Record<string, unknown>[] = [];
      yObjects.forEach((yObj) => {
        objects.push(serializeYObject(yObj));
      });
      res.json({ objects });
    } catch (err) {
      console.error('[InternalBridge] GET objects failed:', err);
      res.status(500).json({ error: 'Failed to load board objects', status: 500 });
    }
  }
);

// POST /internal/boards/:boardId/objects
app.post(
  '/internal/boards/:boardId/objects',
  async (req: Request, res: Response) => {
    const { boardId } = req.params;
    if (!isValidUuid(boardId)) {
      res.status(400).json({ error: 'Invalid boardId UUID', status: 400 });
      return;
    }

    const payload = (req.body ?? {}) as Record<string, unknown>;
    if (!isValidObjectType(payload.type)) {
      res.status(400).json({
        error: `Invalid object type. Allowed types: ${VALID_OBJECT_TYPES.join(', ')}`,
        status: 400,
      });
      return;
    }

    try {
      const room = await boardManager.getOrLoadRoom(boardId);
      const yObjects = getObjectsMap(room.doc);
      const { id, yObj } = buildYObjectFromPayload(payload);

      room.doc.transact(() => {
        yObjects.set(id, yObj);
      }, 'rest-api');

      const serialized = serializeYObject(yObj);
      res.status(201).json({ id, object: serialized });
    } catch (err) {
      console.error('[InternalBridge] POST object failed:', err);
      res.status(500).json({ error: 'Failed to create board object', status: 500 });
    }
  }
);

// PATCH /internal/boards/:boardId/objects/:objectId
app.patch(
  '/internal/boards/:boardId/objects/:objectId',
  async (req: Request, res: Response) => {
    const { boardId, objectId } = req.params;
    if (!isValidUuid(boardId)) {
      res.status(400).json({ error: 'Invalid boardId UUID', status: 400 });
      return;
    }

    const updates = (req.body ?? {}) as Record<string, unknown>;
    if (updates.type !== undefined && !isValidObjectType(updates.type)) {
      res.status(400).json({
        error: `Invalid object type. Allowed types: ${VALID_OBJECT_TYPES.join(', ')}`,
        status: 400,
      });
      return;
    }

    try {
      const room = await boardManager.getOrLoadRoom(boardId);
      const yObjects = getObjectsMap(room.doc);
      const yObj = yObjects.get(objectId);

      if (!yObj) {
        res.status(404).json({ error: 'Object not found on board', status: 404 });
        return;
      }

      const now = Date.now();
      room.doc.transact(() => {
        for (const [key, value] of Object.entries(updates)) {
          if (key === 'id' || value === undefined) continue;
          yObj.set(key, value);
        }
        yObj.set('updatedAt', now);
      }, 'rest-api');

      res.status(200).json({ object: serializeYObject(yObj) });
    } catch (err) {
      console.error('[InternalBridge] PATCH object failed:', err);
      res.status(500).json({ error: 'Failed to update board object', status: 500 });
    }
  }
);

// DELETE /internal/boards/:boardId/objects/:objectId
app.delete(
  '/internal/boards/:boardId/objects/:objectId',
  async (req: Request, res: Response) => {
    const { boardId, objectId } = req.params;
    if (!isValidUuid(boardId)) {
      res.status(400).json({ error: 'Invalid boardId UUID', status: 400 });
      return;
    }

    try {
      const room = await boardManager.getOrLoadRoom(boardId);
      const yObjects = getObjectsMap(room.doc);

      if (!yObjects.has(objectId)) {
        res.status(404).json({ error: 'Object not found on board', status: 404 });
        return;
      }

      room.doc.transact(() => {
        yObjects.delete(objectId);
      }, 'rest-api');

      res.status(200).json({ deleted: true, id: objectId });
    } catch (err) {
      console.error('[InternalBridge] DELETE object failed:', err);
      res.status(500).json({ error: 'Failed to delete board object', status: 500 });
    }
  }
);

// HTTP + WebSocket Server on the same port
const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true });

function rawDataToUint8Array(data: RawData): Uint8Array {
  if (Buffer.isBuffer(data)) {
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  }
  if (data instanceof ArrayBuffer) {
    return new Uint8Array(data);
  }
  if (Array.isArray(data)) {
    return new Uint8Array(Buffer.concat(data));
  }
  return new Uint8Array(data);
}

function handleIncomingWsMessage(
  room: BoardRoom,
  ws: WebSocket,
  client: ClientMetadata,
  data: RawData
): void {
  try {
    const bytes = rawDataToUint8Array(data);
    if (bytes.byteLength === 0) return;

    const decoder = decoding.createDecoder(bytes);
    const messageType = decoding.readVarUint(decoder);

    switch (messageType) {
      case MESSAGE_SYNC: {
        // Peek at sync sub-message type (0 = syncStep1, 1 = syncStep2, 2 = update)
        const savedPos = decoder.pos;
        const syncSubType = decoding.readVarUint(decoder);
        decoder.pos = savedPos;

        const isReadOnlyRole =
          client.role === 'viewer' || client.role === 'commenter';

        if (
          isReadOnlyRole &&
          (syncSubType === syncProtocol.messageYjsSyncStep2 ||
            syncSubType === syncProtocol.messageYjsUpdate)
        ) {
          console.warn(
            `[WS-RBAC] Dropped write message (subType=${syncSubType}) from role='${client.role}' user='${client.userId}' on board='${room.boardId}'`
          );
          return;
        }

        const encoder = encoding.createEncoder();
        encoding.writeVarUint(encoder, MESSAGE_SYNC);
        syncProtocol.readSyncMessage(decoder, encoder, room.doc, ws);

        if (encoding.length(encoder) > 1 && ws.readyState === WebSocket.OPEN) {
          ws.send(encoding.toUint8Array(encoder));
        }
        break;
      }

      case MESSAGE_AWARENESS: {
        const update = decoding.readVarUint8Array(decoder);
        awarenessProtocol.applyAwarenessUpdate(room.awareness, update, ws);
        break;
      }

      case MESSAGE_AI_BATCH: {
        // Reserved for Day 5 undoable AI updates
        break;
      }

      default:
        break;
    }
  } catch (err) {
    console.error(`[WS:${room.boardId}] Failed processing binary message:`, err);
  }
}

wss.on(
  'connection',
  async (ws: WebSocket, boardId: string, client: ClientMetadata) => {
    // Buffer any early client messages (such as client's initial SyncStep1) while loading room
    const earlyMessages: RawData[] = [];
    const earlyHandler = (data: RawData) => {
      earlyMessages.push(data);
    };
    ws.on('message', earlyHandler);

    let room: BoardRoom;
    try {
      room = await boardManager.getOrLoadRoom(boardId);
    } catch (err) {
      console.error(`[WS] Failed loading board room ${boardId}:`, err);
      ws.off('message', earlyHandler);
      ws.close(1011, 'Failed to load board');
      return;
    }

    if (ws.readyState !== WebSocket.OPEN) {
      ws.off('message', earlyHandler);
      return;
    }

    boardManager.addClient(room, ws, client);

    // Switch from early message buffer to live message handler
    ws.off('message', earlyHandler);
    ws.on('message', (data: RawData) => {
      handleIncomingWsMessage(room, ws, client, data);
    });

    ws.on('close', () => {
      boardManager.removeClient(room, ws);
    });

    ws.on('error', (err) => {
      console.error(`[WS:${boardId}] Socket error:`, err);
      boardManager.removeClient(room, ws);
    });

    // Send initial SyncStep1 + existing Awareness states
    ws.send(encodeSyncStep1(room.doc));
    const awarenessClientIds = Array.from(room.awareness.getStates().keys());
    if (awarenessClientIds.length > 0) {
      ws.send(encodeAwarenessMessage(room.awareness, awarenessClientIds));
    }

    // Drain any buffered early client messages
    for (const msg of earlyMessages) {
      handleIncomingWsMessage(room, ws, client, msg);
    }
  }
);

server.on('upgrade', async (req, socket, head) => {
  try {
    if (req.headers.upgrade?.toLowerCase() !== 'websocket') {
      socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }
    const parsedUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    // Strip leading/trailing slashes; support /<boardId> or /ws/<boardId>
    const cleanPath = parsedUrl.pathname.replace(/^\/+|\/+$/g, '');
    const segments = cleanPath.split('/');
    const boardId = segments[segments.length - 1] || '';
    const token = parsedUrl.searchParams.get('token');

    const authResult = await authenticateUpgrade(boardId, token);
    if (!authResult.ok) {
      const statusText =
        authResult.statusCode === 401
          ? 'Unauthorized'
          : authResult.statusCode === 403
          ? 'Forbidden'
          : 'Bad Request';
      socket.write(
        `HTTP/1.1 ${authResult.statusCode} ${statusText}\r\n` +
          `Content-Type: application/json\r\n` +
          `Connection: close\r\n\r\n` +
          JSON.stringify({ error: authResult.reason, status: authResult.statusCode })
      );
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, boardId, authResult.client);
    });
  } catch (err) {
    console.error('[Upgrade] Unexpected error during WS handshake:', err);
    socket.write('HTTP/1.1 500 Internal Server Error\r\nConnection: close\r\n\r\n');
    socket.destroy();
  }
});

async function bootstrap(): Promise<void> {
  await persistence.pool.query('SELECT 1');
  server.listen(config.PORT, () => {
    console.log(
      `[Mirro Sync] Listening on http/ws port ${config.PORT} (instance=${config.INSTANCE_ID}, compactionThreshold=${config.COMPACTION_THRESHOLD})`
    );
  });
}

bootstrap().catch((err) => {
  console.error('[Mirro Sync] Startup failed:', err);
  process.exit(1);
});

async function shutdown(signal: string): Promise<void> {
  console.log(`[Mirro Sync] Received ${signal}, flushing active rooms...`);
  wss.close();
  server.close();
  await boardManager.shutdownAll();
  await redisBus.close();
  await persistence.close();
  process.exit(0);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
