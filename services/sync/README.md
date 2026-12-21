# Mirro Sync Server (`services/sync`)

> **Placeholder for Day 2**

This directory is reserved for the Node.js + TypeScript real-time Yjs WebSocket synchronization server.

## Planned Responsibilities (Day 2+)
- Authenticate WebSocket connections using the shared HS256 `JWT_SECRET`.
- Authorize board room joins and write permissions against `services/api` (`GET /api/internal/boards/{boardId}/access`).
- Broadcast Yjs CRDT updates & awareness states across connected peers via Redis Pub/Sub.
- Persist incremental `board_updates` and compact `board_snapshots` in PostgreSQL.
