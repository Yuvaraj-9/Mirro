# Mirro — Collaborative AI Infinite Whiteboard

Mirro is a production-grade, multi-service collaborative infinite whiteboard featuring real-time Yjs CRDT synchronization, strict server-side RBAC, version history with live CRDT restore, object-anchored comments and `@mentions`, async AI facilitation with single-step cross-user undo, full-board export (`PNG`/`SVG`/`PDF`), templates, voice-to-stickies, and horizontal WebSocket scaling via Redis Pub/Sub.

See [ARCHITECTURE.md](./ARCHITECTURE.md) for the deep engineering defense.

---

## Services Overview

| Service | Directory | Port | Tech Stack |
| --- | --- | --- | --- |
| **Web Client** | `apps/web` | `5173` | React 18, TypeScript, Vite, Tailwind CSS v3, React-Konva, Yjs, IndexedDB, jsPDF |
| **Core API** | `services/api` | `8080` | Java 21, Spring Boot 3.3, Spring Security, JPA, Flyway, PostgreSQL 16 |
| **Realtime Sync** | `services/sync` | `4000` | Node.js 20+, TypeScript, `ws`, `yjs`, `y-protocols`, `lib0`, `pg`, `ioredis` |
| **Async AI Worker** | `services/ai-worker` | `4001` | Node.js 20+, TypeScript, BullMQ, `ioredis`, `@dagrejs/dagre`, Gemini Developer API |
| **Load Balancer (Scale Mode)** | `infra/nginx.conf` | `4000` | Nginx 1.27 Alpine reverse proxy fronting `sync-1` and `sync-2` |

---

## Local Quickstart (All 4 Services)

### 1. Configure Environment
Copy `.env.example` to `.env` (gitignored) and add your Google AI Studio key to `GEMINI_API_KEY`:

```powershell
Copy-Item .env.example .env
```

### 2. Start PostgreSQL 16 & Redis 7
```powershell
docker compose up -d --wait
```

### 3. Start Realtime Sync Server (`:4000`)
```powershell
cd services/sync
npm install
npm run dev   # or: npm run build; npm start
```

### 4. Start Async AI Worker (`:4001`)
```powershell
cd services/ai-worker
npm install
npm run dev   # or: npm run build; npm start
```

### 5. Start Spring Boot Core API (`:8080`)
```powershell
$env:ENABLE_EVAL_HOOKS = "true"
mvn -f services/api/pom.xml spring-boot:run
```

### 6. Start React Web Client (`:5173`)
```powershell
cd apps/web
npm install
npm run dev
```

### Scaled 2-Instance Sync Mode (Redis Pub/Sub + Nginx)
```powershell
docker compose -f docker-compose.scale.yml up --build -d
```

---

## Production Deployment (Vercel + Railway)

- **Vercel (`apps/web`):** Set Root Directory to `apps/web`. `apps/web/vercel.json` proxies `/api/:path*` to `https://mirro-production-cadff403.up.railway.app/api/:path*` before the SPA fallback rewrite. Leave `VITE_API_URL` unset (or set to `https://mirroai.vercel.app`) to use same-origin `/api/*` routing without double `/api/api` paths, and set `VITE_SYNC_URL` to your Railway Sync WebSocket URL (`wss://...`).
- **Railway (`services/api`, `services/sync`, `services/ai-worker`):** Deploy each service from its `Dockerfile` alongside Railway PostgreSQL and Redis plugins, sharing the same `JWT_SECRET` and `INTERNAL_API_SECRET` across all three services and setting `ENABLE_EVAL_HOOKS=true` on `services/api` when evaluation hooks are required.

---

## Environment Variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | `postgresql://mirro:mirro_secret@localhost:5432/mirro` | Sync Server PostgreSQL connection string |
| `SPRING_DATASOURCE_URL` | `jdbc:postgresql://localhost:5432/mirro` | Spring Boot JDBC URL |
| `REDIS_URL` | `redis://localhost:6379` | Redis Pub/Sub & BullMQ queue broker |
| `JWT_SECRET` | dev 32+ char fallback | Shared HS256 secret across Core API & Sync Server |
| `INTERNAL_API_SECRET` | dev secret | Shared `X-Internal-Secret` for internal service bridges |
| `ENABLE_EVAL_HOOKS` | `false` (`true` in `.env.example`) | Gates `POST /api/eval/session` and `/api/eval/boards/{id}/seed` |
| `COMPACTION_THRESHOLD` | `50` | Number of `board_updates` before snapshot compaction |
| `SYNC_SERVER_INTERNAL_URL` | `http://localhost:4000` | Core API & AI Worker → Sync Server base URL |
| `CORE_API_URL` | `http://localhost:8080` | Sync Server & AI Worker → Core API base URL |
| `AI_WORKER_URL` | `http://localhost:4001` | Core API → AI Worker base URL |
| `GEMINI_API_KEY` | *(blank)* | Google AI Studio key (`x-goog-api-key` header) |
| `GEMINI_MODEL` | `gemini-3.8-flash` | Preferred Gemini model (chains to `gemini-3.5-flash-lite`, `gemini-helium`) |
| `VITE_API_URL` | `http://localhost:8080` | Web Client REST API URL |
| `VITE_SYNC_URL` | `ws://localhost:4000` | Web Client WebSocket URL |

---

## Verification Suites & Eval Hooks

### Test Logins & Instant 4-Role Eval Session
You can either register a new account directly at `/register` on the live app (`https://mirroai.vercel.app/register`) or mint a fresh board with 4 pre-assigned role accounts (`owner`, `editor`, `commenter`, `viewer`) in one call when `ENABLE_EVAL_HOOKS=true`:

```bash
curl -X POST https://mirroai.vercel.app/api/eval/session
```

Response returns `board_id`, `owner_token`, `editor_token`, `commenter_token`, and `viewer_token`. Open any role directly in the browser via:
`https://mirroai.vercel.app/board/<board_id>?token=<owner_token>`

```powershell
# Day 1: Auth, RBAC & Eval Session Hook
& "C:\Program Files\Git\bin\bash.exe" scripts/verify-day1.sh

# Day 2: CRDT concurrency, Socket RBAC, compaction & restart persistence
node scripts/verify-day2.mjs

# Day 4: Live CRDT version restore, @mentions & 2,000-object benchmark
node scripts/verify-day4.mjs

# Day 5: Async AI modes (Diagram, Cluster, Summary) & cross-user single-step undo
node scripts/verify-day5.mjs

# Day 6: Live Gemini check, AI Critique comments, 6-client stress test & 2-instance Redis sync
node scripts/verify-day6.mjs
```

---

## AI Usage Log (Critical Engineering Entries)

| Area | How AI Was Used | Human / Automated Verification |
| --- | --- | --- |
| **CRDT & Undoable AI Protocol** | Designed nested `Y.Map` object schema, `POST /internal/boards/:id/ai-apply`, and `MESSAGE_AI_BATCH = 100` wire framing so async AI edits remain 1-click undoable across all editors. | Verified via `scripts/verify-day2.mjs` & `scripts/verify-day5.mjs` (cross-user `editor.undo()`/`redo()`). |
| **Canvas Performance & Resize Fix** | Implemented 300px-padded viewport culling, LOD/shadow budgets for 2,000 objects, and resolved Konva `<Transformer>` double `onTransformEnd` scale-reset conflict. | Verified via `scripts/verify-day4.mjs` (`241 ms` WS sync, `66 ms` REST GET at 2,000 objects) and `vite build`. |
| **Async AI Worker & Fallback Chain** | Built BullMQ worker (`cluster`, `diagram` + Dagre, `summarize`, `critique`) and Gemini Developer API model fallback chain (`gemini-3.8-flash` → `gemini-3.5-flash-lite` → offline fallback). | Verified live Gemini responses (`usedFallback=false`) via `scripts/verify-day6.mjs`. |
| **Production Deployment Hardening** | Migrated `services/sync` and `services/ai-worker` to `NodeNext` ESM `.js` imports for Node 20 Docker builds, added Vercel `/api/:path*` proxy rewrite, and fixed stale-token `401`/`403` WebSocket retry loops. | Verified via `npm run build` + `node dist/index.js` smoke tests and `mvn test-compile`. |

---

## Feature Checklist

- [x] Monorepo, Docker Compose (PostgreSQL 16 + Redis 7), Flyway migrations (`V1`, `V2`)
- [x] JWT Auth, Workspaces, Boards, Share Links, strict server-side RBAC (`owner`/`editor`/`commenter`/`viewer`)
- [x] Mandatory Eval Hooks (`POST /api/eval/session`, `GET/POST/PATCH/DELETE /api/boards/{id}/objects`, `POST /api/eval/boards/{id}/seed`)
- [x] Yjs WebSocket CRDT Sync Engine, socket-level read-only enforcement, binary snapshot compaction, IndexedDB offline merge
- [x] React-Konva infinite canvas (6 object types, 8-anchor resize `<Transformer>`, inline text editing, live cursors & selections, 2,000-object viewport culling)
- [x] Per-user `Y.UndoManager` tracking `'local'` and `'ai-facilitator'`
- [x] Version History with non-destructive live forward CRDT diff restore
- [x] Object-anchored Comments, threaded replies, `@mentions`, and live Notification Bell
- [x] Async AI Facilitator (BullMQ + Gemini Developer API + Dagre auto-layout): Cluster Stickies, Text-to-Diagram, Board Summary with Action Items
- [x] **G1:** Full-board Export (`PNG 2x`, standalone `SVG`, aspect-ratio-matched `PDF`) & Templates (`Sprint Retrospective`, `User Journey Map`, `System Architecture Starter`)
- [x] **Bonus 1:** AI **"Critique My System Design"** leaving real object-anchored comments
- [x] **Bonus 2:** **Voice to Sticky Notes** (`SpeechRecognition` + interim preview + text fallback)
- [x] **Bonus 3:** **2-Instance Realtime Sync Scaling** via Redis Pub/Sub (`docker-compose.scale.yml` + `infra/nginx.conf`)
- [x] Production multi-stage `Dockerfile`s (`api`, `sync`, `ai-worker`) & `apps/web/vercel.json`
