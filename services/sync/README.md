# Mirro Realtime Yjs Sync Server (`services/sync`)

Node.js + TypeScript WebSocket & HTTP CRDT synchronization engine built on `yjs`, `y-protocols`, `lib0`, `ws`, PostgreSQL binary persistence, and Redis Pub/Sub.

## Capabilities (Day 2)
- **Standard `y-websocket` Binary Protocol** on `ws://localhost:4000/<boardId>?token=<jwt>`.
- **Handshake Auth & Socket-Level RBAC**: Verifies HS256 JWTs and queries `services/api` (`/api/internal/boards/:boardId/access`), dropping `syncStep2` and `update` frames from `viewer` and `commenter` roles while allowing `syncStep1` and Awareness.
- **Race-Free Room Management**: `BoardManager` deduplicates concurrent cold loads via `loadingPromises`, serializes per-room DB writes, and evicts idle rooms after 30s with final compaction.
- **PostgreSQL Binary Persistence & Compaction**: Appends incremental binary CRDT updates to `board_updates` and compacts into `board_snapshots` once `COMPACTION_THRESHOLD` (default `50`) is reached.
- **Multi-Instance Redis Pub/Sub**: Broadcasts binary document updates and awareness states across instances via `mirro:board:<boardId>:updates` and `mirro:board:<boardId>:awareness`.
- **Internal HTTP CRDT Bridge**: Exposes `GET/POST/PATCH/DELETE /internal/boards/:boardId/objects` (protected by `X-Internal-Secret`) so Spring Boot REST mutations transact directly on the live `Y.Doc`.

## Commands
```bash
npm install
npx tsc --noEmit
npm start
```
