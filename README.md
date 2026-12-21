# Mirro — Collaborative AI Infinite Whiteboard

Mirro is a production-grade, multi-service collaborative infinite whiteboard built with a polyglot architecture designed for real-time CRDT synchronization, strict role-based access control (RBAC), and asynchronous AI capabilities.

## Monorepo Architecture

```text
Mirro/
├── apps/
│   └── web/                 # React 18 + TypeScript + Vite + Tailwind CSS v3 Web Client
├── services/
│   ├── api/                 # Java 21 + Spring Boot 3.3 Core REST API & RBAC Authority
│   ├── sync/                # [Day 2] Node.js Yjs WebSocket CRDT Sync Server
│   └── ai-worker/           # [Day 5] Node.js BullMQ AI Canvas Generation Worker
├── scripts/
│   └── verify-day1.sh       # Automated curl verification script for Day 1 API & RBAC
├── docker-compose.yml       # PostgreSQL 16 + Redis 7 with healthchecks & volumes
└── .env.example             # Shared environment configuration template
```

## Day 1 Scope & Capabilities

- **Infrastructure**: PostgreSQL 16 (`:5432`) and Redis 7 (`:6379`) via Docker Compose with healthchecks and named volumes.
- **Database Schema**: Complete 11-table schema managed by Flyway (`V1__init_schema.sql`), covering users, workspaces, boards, role memberships, share links, and forward-compatible tables for Yjs snapshots/updates, version history, comments, and notifications.
- **Core API (`services/api`)**:
  - Stateless HS256 JWT authentication (`/api/auth/register`, `/api/auth/login`, `/api/auth/me`) with cross-service claims (`sub`, `email`, `name`, `iat`, `exp`).
  - Centralized `BoardPermissionService` enforcing hierarchical RBAC (`owner` > `editor` > `commenter` > `viewer`) across board and workspace memberships.
  - Workspaces, Boards, Member Management, and Share Link creation/redemption APIs.
  - Internal access verification endpoint (`/api/internal/boards/{boardId}/access`) protected by `X-Internal-Secret` for the Day 2 Sync Server.
  - Deterministic evaluation test hook (`POST /api/eval/session`) gated by `ENABLE_EVAL_HOOKS`.
- **Web Client (`apps/web`)**:
  - Login & Registration flows with JWT persistence.
  - Protected Workspace & Board Dashboard.
  - Share Link join flow (`/share/:token`) with auth redirect preservation.
  - Role-aware Board Shell (`/board/:boardId`) featuring inline title editing for `owner`/`editor`, role badge, and an interactive Share & Member Management modal for `owner`.

## Local Setup & Quickstart (Day 1)

### Prerequisites
- Docker & Docker Compose
- Java 21+ & Maven 3.9+
- Node.js 20+ & npm

### 1. Start Infrastructure
```bash
cp .env.example .env
docker compose up -d
```

### 2. Run Spring Boot Core API (`:8080`)
```bash
cd services/api
mvn test
ENABLE_EVAL_HOOKS=true mvn spring-boot:run
```

### 3. Verify API & RBAC Contract
```bash
bash scripts/verify-day1.sh
```

### 4. Run React Web Client (`:5173`)
```bash
cd apps/web
npm install
npm run dev
```
Open `http://localhost:5173` in your browser.
