# Mirro — Architecture & Engineering Defense

This document explains the core distributed-systems design choices behind **Mirro**, a polyglot, multi-service collaborative infinite whiteboard.

---

## 1. Multi-Service Architecture & Data Flow

```mermaid
flowchart LR
  Browser["Web Client (React-Konva + Yjs + IndexedDB)"]
  Vercel["Vercel Edge (/api/* Proxy + SPA)"]
  Api["Core API (Spring Boot 3, :8080)"]
  Nginx["Nginx WS Load Balancer (:4000)"]
  Sync1["Sync Instance 1 (Yjs WS)"]
  Sync2["Sync Instance 2 (Yjs WS)"]
  Redis["Redis 7 (Pub/Sub + BullMQ)"]
  AiWorker["Async AI Worker (BullMQ + Dagre, :4001)"]
  Gemini["Gemini Developer API"]
  Pg["PostgreSQL 16 (Flyway V1/V2)"]

  Browser -- "HTTPS /api/*" --> Vercel
  Vercel -- "Rewrite /api/:path*" --> Api
  Browser -- "WSS (y-websocket + 100/101)" --> Nginx
  Nginx --> Sync1
  Nginx --> Sync2
  Api -- "X-Internal-Secret Bridge" --> Sync1
  Api -- "Enqueue AI Jobs (202)" --> AiWorker
  Api --> Pg
  Sync1 <--> Redis
  Sync2 <--> Redis
  Sync1 --> Pg
  Sync2 --> Pg
  AiWorker <--> Redis
  AiWorker -- "Structured JSON" --> Gemini
  AiWorker -- "ai-apply / events" --> Sync1
  AiWorker -- "Critique Comments" --> Api
```

Mirro separates control-plane state, real-time CRDT synchronization, and asynchronous LLM work into four focused services:

| Service | Stack | Port | Responsibility |
| --- | --- | --- | --- |
| **Web Client (`apps/web`)** | React 18, TypeScript, Vite, Tailwind v3, React-Konva, Yjs, jsPDF | `5173` | Infinite canvas with 2,000-object viewport culling, IndexedDB offline persistence, Voice-to-Stickies, Templates, PNG/SVG/PDF export, AI Facilitator UI |
| **Core API (`services/api`)** | Java 21, Spring Boot 3.3, Spring Security, JPA, Flyway | `8080` | Auth (HS256 JWT), Workspaces/Boards/Share Links, hierarchical RBAC, Version History, Comments & `@mentions`, Notifications, AI orchestration, eval test hooks |
| **Realtime Sync Server (`services/sync`)** | Node.js 20+, TypeScript, `ws`, `yjs`, `y-protocols`, `pg`, `ioredis` | `4000` | Stateless-horizontal WebSocket CRDT engine, socket-level RBAC, binary PostgreSQL persistence & compaction, Redis Pub/Sub relay, internal CRDT bridge |
| **Async AI Worker (`services/ai-worker`)** | Node.js 20+, TypeScript, BullMQ, `ioredis`, `@dagrejs/dagre` | `4001` | Background queue (`mirro-ai-jobs`), Gemini Developer API structured JSON client with model fallback chain, Cluster/Diagram/Summary/Critique processors |
| **PostgreSQL 16** | Persistent relational + binary store | `5432` | Users, workspaces, boards, RBAC memberships, comments, notifications, `board_versions`, `board_snapshots`, `board_updates` |
| **Redis 7** | Pub/Sub + BullMQ broker | `6379` | Cross-instance sync broadcast (`updates`, `awareness`, `events`) and async AI job queue |

### End-to-End Request Paths
- **Realtime Canvas Edits:** Browser (`Y.Doc`) ↔ WebSocket (`services/sync`) ↔ Redis Pub/Sub ↔ peer browsers + PostgreSQL (`board_updates` / `board_snapshots`).
- **REST Object Bridge:** External REST client / eval harness → `services/api` (RBAC) → `services/sync` `/internal/boards/:id/objects` → mutates the **live** `Y.Doc` → broadcasts immediately over WebSockets and persists to PostgreSQL.
- **Async AI Tasks:** Browser → `services/api` (`EDITOR`+ check) → HTTP `202` + `services/ai-worker` (BullMQ) → Gemini Developer API → `services/sync` `/internal/boards/:id/ai-apply` (single `'ai-facilitator'` transaction) → `MESSAGE_AI_BATCH = 100` to every connected client.

---

## 2. Nested `Y.Map` CRDTs & Offline Conflict Merging

Each board is backed by one `Y.Doc` with a top-level map:

`const yObjects = ydoc.getMap<Y.Map<unknown>>('objects')`

Every canvas object is stored as a **nested `Y.Map`** keyed by its UUID—never as a serialized JSON blob. This gives Mirro **property-level conflict resolution**:

- If User A drags an object (`x`, `y`) while User B simultaneously edits its `text` or `color`, Yjs merges both fields independently with zero lost updates.
- When a client goes offline (or clicks **Simulate Offline**), `y-indexeddb` persists every local mutation in IndexedDB. On reconnect, `y-websocket` exchanges state vectors (`SyncStep1` / `SyncStep2`) and merges offline edits deterministically with all remote changes made while disconnected.
- Because the REST bridge (`POST`/`PATCH`/`DELETE /api/boards/{boardId}/objects`) writes into the exact same live `Y.Doc`, REST edits and WebSocket edits are mathematically indistinguishable CRDT operations.

---

## 3. Binary Snapshot Compaction & Sub-2s Load at 2,000 Objects

Storing thousands of incremental Yjs updates indefinitely degrades cold-start load time. Mirro solves this with a two-table persistence design in PostgreSQL:

- `board_updates (seq BIGSERIAL PK, board_id, update_data BYTEA, created_at)` — append-only log of incremental binary Yjs updates.
- `board_snapshots (board_id PK, snapshot_data BYTEA, last_update_seq BIGINT, updated_at)` — compacted full Yjs state up to `last_update_seq`.

### Race-Free Loading & Write Serialization
1. **Cold-Load Deduplication:** `BoardManager.getOrLoadRoom(boardId)` deduplicates concurrent joins with a `loadingPromises` map. If 20 sockets or REST calls hit a cold board simultaneously, PostgreSQL is queried **once**.
2. **Per-Room Serialized Write Chain:** Each `BoardRoom` maintains a sequential promise chain (`enqueueWrite`). Incremental inserts and compactions never race each other.
3. **Transactional Compaction:** Once `pendingUpdateCount >= COMPACTION_THRESHOLD` (default `50`), the sync server encodes `Y.encodeStateAsUpdate(room.doc)` at `compactedUpToSeq` and executes a single PostgreSQL transaction:
   - `INSERT ... ON CONFLICT (board_id) DO UPDATE` into `board_snapshots`
   - `DELETE FROM board_updates WHERE board_id = $1 AND seq <= $2`
4. **Measured Performance (Day 4 Benchmark):**
   - **2,000-object bulk seed + compaction:** `443 ms` (`853.8 KB` binary snapshot)
   - **Fresh WebSocket client full sync (`SyncStep1` → `SyncStep2`):** `241 ms`
   - **`GET /api/boards/{boardId}/objects` (2,000 objects):** `66 ms`
   - On the client, `BoardCanvas` applies 300px-padded viewport culling, `React.memo`, dynamic drop-shadow budgets (`visibleCount <= 250 && scale >= 0.35`), and zoom LOD (`scale >= 0.22`).

---

## 4. Single-Step Undoable Async AI (`ai-apply` + `MESSAGE_AI_BATCH = 100`)

A common failure mode of collaborative AI tools is that generated diagrams either cannot be undone or require pressing `Ctrl+Z` 20 times. Mirro guarantees **1-click cross-user undo** for every AI operation:

1. **Atomic Server Transaction:** `POST /internal/boards/:boardId/ai-apply` wraps all AI `creates`, `updates`, and `deletes` in **one** transaction tagged with origin `'ai-facilitator'`:
   `room.doc.transact(() => { ... }, 'ai-facilitator')`
2. **Dedicated Wire Channel (`MESSAGE_AI_BATCH = 100`):** In `room.doc.on('update', (update, origin))`, when `origin === 'ai-facilitator'`:
   - It is **not** sent over standard `MESSAGE_SYNC = 0` (which would strip the origin tag).
   - It **is** broadcast over custom binary lib0 frame `MESSAGE_AI_BATCH = 100` (and relayed across Redis Pub/Sub with `isAiBatch: true`).
   - It **is** persisted to PostgreSQL `board_updates` normally so late-joining users and refreshes receive the exact AI objects via `SyncStep2`.
3. **Origin-Preserving Client Application:** Every browser registers `provider.messageHandlers[100]` and executes:
   ```ts
   undoManager.stopCapturing();
   Y.applyUpdate(ydoc, update, 'ai-facilitator');
   undoManager.stopCapturing();
   ```
4. **Shared Undo Stack:** Because each client's `Y.UndoManager` tracks `Set(['local', 'ai-facilitator'])`, **any** connected `owner` or `editor` can revert the entire AI-generated diagram or sticky clustering—even one triggered by a teammate—in a single `Ctrl+Z` (and restore it with `Ctrl+Shift+Z`).

---

## 5. Horizontal Scaling via Redis Pub/Sub (`docker-compose.scale.yml`)

Each `services/sync` process is assigned an `INSTANCE_ID` (e.g., `sync-1`, `sync-2`) and subscribes to three Redis Pub/Sub channels per active board:

| Channel | Payload | Echo Prevention |
| --- | --- | --- |
| `mirro:board:<id>:updates` | Base64 binary Yjs update + `isAiBatch` flag | Drops envelopes where `instanceId === config.INSTANCE_ID` |
| `mirro:board:<id>:awareness` | Base64 binary Awareness state (cursors & selections) | Drops self-published envelopes |
| `mirro:board:<id>:events` | JSON `MESSAGE_BOARD_EVENT = 101` (comments, restores, AI progress) | Drops self-published envelopes |

When an AI batch arrives over Redis (`isAiBatch === true`), the receiving instance applies it locally with origin `'redis-remote-ai'` (preventing a duplicate PostgreSQL insert) and broadcasts it to its own local sockets via `MESSAGE_AI_BATCH = 100`, preserving single-step undo across all instances.

In `docker-compose.scale.yml`, `infra/nginx.conf` fronts `sync-1` and `sync-2` on port `4000` with WebSocket `Upgrade` headers, `ip_hash`, and `3600s` read/send timeouts.

---

## 6. Server-Side RBAC Enforcement

Mirro enforces its role hierarchy (`owner` > `editor` > `commenter` > `viewer`) on the server at **every** boundary—never trusting client-side UI hiding:

- **Core API (`BoardPermissionService`):** Resolves effective role by checking `board_members` first and falling back to `workspace_members`.
  - `VIEWER+`: Read board metadata, objects, versions, comments, AI job status.
  - `COMMENTER+`: Post/reply/resolve comments (blocked from object mutation, versions, and AI actions with HTTP `403`).
  - `EDITOR+`: Create/update/delete objects, save/restore versions, trigger AI Cluster/Diagram/Summarize/Critique.
  - `OWNER`: Delete board, manage members, create/revoke share links.
- **Sync WebSocket Handshake:** Verifies the HS256 JWT signature and calls `GET /api/internal/boards/{boardId}/access?userId=...` with `X-Internal-Secret` during HTTP `upgrade`. Unauthorized connections are rejected with `401` / `403`.
- **Socket-Level Write Blocking:** On every incoming `MESSAGE_SYNC` frame, if `client.role` is `'viewer'` or `'commenter'`, `syncStep2` (`1`) and `update` (`2`) frames are dropped silently while `syncStep1` (`0`) stays allowed so read-only users always receive live updates.
- **Internal Service Endpoints:** All `/api/internal/*` and `/internal/*` routes require `X-Internal-Secret` validated via constant-time comparison (`MessageDigest.isEqual` / `crypto.timingSafeEqual`).

---

## 7. Data Model

### Relational & Binary Persistence Schema (PostgreSQL 16, Flyway `V1` + `V2`)

| Group | Table | Key Columns & Purpose |
| --- | --- | --- |
| **Auth & Tenancy** | `users` | `id (UUID PK)`, `email (UNIQUE)`, `name`, `password_hash (BCrypt)` |
| | `workspaces`, `workspace_members` | Workspace ownership & inherited roles (`owner`, `editor`, `commenter`, `viewer`) |
| | `boards`, `board_members`, `board_share_links` | Board metadata, per-board role overrides, revocable token share links |
| **CRDT Persistence** | `board_snapshots` | `board_id (PK)`, `snapshot_data (BYTEA)`, `last_update_seq (BIGINT)` |
| | `board_updates` | `seq (BIGSERIAL PK)`, `board_id`, `update_data (BYTEA)`, index `(board_id, seq)` |
| **Version History** | `board_versions` | `id (UUID PK)`, `board_id`, `label`, `snapshot_data (BYTEA)`, `created_by`, index `(board_id, created_at DESC)` |
| **Collaboration** | `comments` | `id (UUID PK)`, `board_id`, `object_id`, `parent_id`, `author_id`, `content`, `resolved` |
| | `notifications` | `id (UUID PK)`, `user_id`, `board_id`, `comment_id`, `message`, `is_read`, index `(user_id, is_read, created_at DESC)` |

### Canonical Yjs CRDT Object Schema (`ydoc.getMap('objects')`)
Each entry is a nested `Y.Map` keyed by UUID `id` with canonical fields: `id`, `type` (`sticky | rect | ellipse | text | connector | frame`), `x`, `y`, `w`, `h`, `text`, `color`, `fromId`, `toId`, `points`, `parentId`, `zIndex`, `createdBy`, `updatedAt`.

---

## 8. Key Architectural Trade-Offs

| Decision | Chosen Approach | Alternative Considered | Trade-Off & Rationale |
| --- | --- | --- | --- |
| **Service Split** | Spring Boot Core API + Node.js Yjs Sync + Node.js AI Worker | Single monolithic backend | Adds internal HTTP/Redis hops (`X-Internal-Secret`), but lets each layer use its strongest ecosystem (Spring Security/JPA/Flyway for RBAC & data integrity; native JS `yjs`/BullMQ for CRDTs & queues). |
| **Conflict Resolution** | Yjs nested `Y.Map` per object | Operational Transformation (OT) or whole-object JSON replacement | Slightly larger binary payloads than plain JSON, but enables lock-free offline IndexedDB merges and property-level concurrent edits (`x`/`y` vs `text`) without a central lock manager. |
| **CRDT Storage** | Append-only `board_updates` + transactional compaction into `board_snapshots` | Rewriting full snapshot on every keystroke | Requires a serialized per-room write queue to avoid write/compaction races, but keeps writes O(1) while guaranteeing `< 250 ms` cold loads at 2,000 objects. |
| **Async AI & Undo** | BullMQ queue + single-transaction `ai-apply` over `MESSAGE_AI_BATCH = 100` | Synchronous HTTP LLM call returning shapes to one browser | Introduces custom binary frame `100` alongside `y-websocket`, but prevents HTTP timeouts, streams progress to all teammates, and guarantees 1-click cross-user `Ctrl+Z` undo. |
| **Canvas Rendering** | React-Konva with 300px viewport culling, CSS dot grid, dynamic shadow/LOD budget | Drawing grid & all 2,000 shapes every frame | Slight complexity in coordinate culling/zoom LOD, but keeps pan/zoom smooth at 60 FPS even on dense 2,000-object boards. |
