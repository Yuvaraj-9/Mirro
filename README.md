# Mirro — Collaborative AI Infinite Whiteboard

Mirro is a production-grade, multi-service collaborative infinite whiteboard built with a polyglot architecture designed for real-time CRDT synchronization, strict role-based access control (RBAC), version history, object-anchored discussions, and single-step undoable asynchronous AI facilitation.

## Monorepo Architecture

```text
Mirro/
├── apps/
│   └── web/                 # React 18 + TypeScript + Vite + Tailwind v3 + React-Konva + Yjs Client (:5173)
├── services/
│   ├── api/                 # Java 21 + Spring Boot 3.3 Core REST API, RBAC & Orchestration (:8080)
│   ├── sync/                # Node.js + TypeScript Yjs WebSocket CRDT Sync Engine (:4000)
│   └── ai-worker/           # Node.js + TypeScript BullMQ + Gemini + Dagre Async AI Worker (:4001)
├── scripts/
│   ├── verify-day1.sh       # Day 1 Auth, RBAC & Eval Hook curl verification
│   ├── verify-day2.mjs      # Day 2 CRDT concurrency, Socket RBAC & compaction verification
│   ├── verify-day4.mjs      # Day 4 Live CRDT restore, @mentions & 2,000-object benchmark
│   └── verify-day5.mjs      # Day 5 Async AI modes, live progress & cross-user single-step undo
├── docker-compose.yml       # PostgreSQL 16 + Redis 7 with healthchecks & volumes
└── .env.example             # Shared environment configuration template
```

## Implemented Capabilities (Days 1–5)

- **Infrastructure**: PostgreSQL 16 (`:5432`) and Redis 7 (`:6379`) via Docker Compose.
- **Core API (`services/api`, port `8080`)**:
  - Stateless HS256 JWT authentication, Workspaces, Boards, Member Management, Share Links, and `POST /api/eval/session`.
  - Centralized `BoardPermissionService` enforcing hierarchical RBAC (`owner` > `editor` > `commenter` > `viewer`).
  - CRDT-Native Object REST Endpoints (`GET/POST/PATCH/DELETE /api/boards/{boardId}/objects`) proxying through `SyncBridgeService`.
  - Version History (`GET/POST /api/boards/{boardId}/versions`, non-destructive live CRDT `/restore`), Object-Anchored Comments/Threads/`@mentions`, and Real-Time Notifications (`/api/notifications`).
  - AI Facilitator Orchestration (`POST /api/boards/{boardId}/ai/{cluster,diagram,summarize}` -> HTTP `202`, `GET /api/boards/{boardId}/ai/jobs/{jobId}`) via `AiWorkerBridgeService`.
- **Realtime Sync Server (`services/sync`, port `4000`)**:
  - Standard `y-websocket` binary protocol + custom channels `MESSAGE_AI_BATCH = 100` (undoable `'ai-facilitator'` CRDT batches) and `MESSAGE_BOARD_EVENT = 101` (live comments, restores, and AI progress).
  - Socket-level RBAC, PostgreSQL `board_updates` + `board_snapshots` compaction, forward CRDT diff version restore, atomic `/internal/boards/:boardId/ai-apply`, and multi-instance Redis Pub/Sub relay.
- **Async AI Facilitator Worker (`services/ai-worker`, port `4001`)**:
  - BullMQ queue (`mirro-ai-jobs`, concurrency `4`) streaming `AI_JOB_PROGRESS` events (`queued` -> `analyzing` -> `generating` -> `applying` -> `completed`).
  - Powered by Gemini structured JSON (`gemini-3.5-flash-lite`) with deterministic fallback: Sticky Note Theme Clustering, Dagre Auto-Layout Text-to-Diagram, and Board Summary with Priority Action Items.
- **Web Client (`apps/web`, port `5173`)**:
  - React-Konva infinite canvas (6 object types, 2,000-object viewport culling & LOD, 8-anchor resize `<Transformer>`, inline text overlay, live remote cursors/selections, IndexedDB offline persistence).
  - Per-user `Y.UndoManager` tracking `Set(['local', 'ai-facilitator'])` for single-step `Ctrl+Z` undo of local and AI edits.
  - Slide-over drawers for **AI Facilitator**, **Comments & @Mentions**, and **Version History**, plus live **Notification Bell**.

## Local Setup & Running All 4 Services

### 1. Start Infrastructure
```powershell
docker compose up -d
```

### 2. Start Realtime Sync Server (`:4000`)
```powershell
cd services/sync
npm install
npm start
```

### 3. Start Async AI Worker (`:4001`)
```powershell
cd services/ai-worker
npm install
npm start
```

### 4. Start Spring Boot Core API (`:8080`)
```powershell
$env:ENABLE_EVAL_HOOKS = "true"
mvn -f services/api/pom.xml spring-boot:run
```

### 5. Start React Web Client (`:5173`)
```powershell
cd apps/web
npm install
npm run dev
```

### 6. Run Verification Suites
```powershell
& "C:\Program Files\Git\bin\bash.exe" scripts/verify-day1.sh
node scripts/verify-day2.mjs
node scripts/verify-day4.mjs
node scripts/verify-day5.mjs
```
