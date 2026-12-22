# Mirro — Collaborative AI Infinite Whiteboard

Mirro is a production-grade, multi-service collaborative infinite whiteboard built with a polyglot architecture designed for real-time CRDT synchronization, strict role-based access control (RBAC), and asynchronous AI capabilities.

## Monorepo Architecture

```text
Mirro/
├── apps/
│   └── web/                 # React 18 + TypeScript + Vite + Tailwind v3 + Yjs/IndexedDB Client
├── services/
│   ├── api/                 # Java 21 + Spring Boot 3.3 Core REST API, RBAC & CRDT REST Bridge
│   ├── sync/                # Node.js + TypeScript Yjs WebSocket CRDT Sync Engine (:4000)
│   └── ai-worker/           # [Day 5] Node.js BullMQ AI Canvas Generation Worker
├── scripts/
│   ├── verify-day1.sh       # Automated curl verification script for Day 1 API & RBAC
│   └── verify-day2.mjs      # Automated CRDT concurrency, Socket RBAC, & compaction verifier
├── docker-compose.yml       # PostgreSQL 16 + Redis 7 with healthchecks & volumes
└── .env.example             # Shared environment configuration template
```

## Implemented Capabilities (Days 1–2)

- **Infrastructure**: PostgreSQL 16 (`:5432`) and Redis 7 (`:6379`) via Docker Compose.
- **Core API (`services/api`, port `8080`)**:
  - Stateless HS256 JWT authentication, Workspaces, Boards, Member Management, Share Links, and `POST /api/eval/session`.
  - Centralized `BoardPermissionService` enforcing hierarchical RBAC (`owner` > `editor` > `commenter` > `viewer`).
  - CRDT-Native Object REST Endpoints (`GET/POST/PATCH/DELETE /api/boards/{boardId}/objects`) proxying through `SyncBridgeService` into the Sync Server's live `Y.Doc`.
- **Realtime Sync Server (`services/sync`, port `4000`)**:
  - Standard `y-websocket` binary protocol (`ws`, `yjs`, `y-protocols`, `lib0`) with HS256 JWT + Spring Boot internal access verification on handshake.
  - Socket-level RBAC dropping rogue `syncStep2` and `update` frames from `viewer` and `commenter` sockets.
  - Race-free `BoardManager` with `loadingPromises` deduplication, per-room serialized DB writes, PostgreSQL binary `board_updates` + automatic `board_snapshots` compaction, and 30s idle eviction.
  - Multi-instance Redis Pub/Sub update & awareness broadcasting.
- **Web Client (`apps/web`, port `5173`)**:
  - `useBoardSync` hook combining `IndexeddbPersistence` (`y-indexeddb`) + `WebsocketProvider` (`y-websocket`) + Awareness presence.
  - Live CRDT Workbench on `/board/:boardId` with connection status badge, presence avatars, offline simulation toggle, quick-add toolbar, and live `Y.Map` property sync.

## Local Setup & Running All 3 Services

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

### 3. Start Spring Boot Core API (`:8080`)
```powershell
$env:ENABLE_EVAL_HOOKS = "true"
mvn -f services/api/pom.xml spring-boot:run
```

### 4. Start React Web Client (`:5173`)
```powershell
cd apps/web
npm install
npm run dev
```

### 5. Run Verification Suites
```powershell
& "C:\Program Files\Git\bin\bash.exe" scripts/verify-day1.sh
node scripts/verify-day2.mjs
```
