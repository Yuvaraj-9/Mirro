# Mirro Async AI Facilitator Worker (`services/ai-worker`)

Node.js + TypeScript asynchronous AI worker powered by **BullMQ**, **Redis**, **Gemini API** (`gemini-2.5-flash`), and **`@dagrejs/dagre`** auto-layout.

## Capabilities (Day 5)
- **BullMQ Job Queue (`mirro-ai-jobs`, concurrency `4`)**: Non-blocking HTTP `202 Accepted` job creation (`POST /internal/ai/jobs`) and status polling (`GET /internal/ai/jobs/:jobId`).
- **Live WebSocket Progress Streaming**: Streams `AI_JOB_PROGRESS` events (`queued` → `analyzing` → `generating` → `applying` → `completed` / `failed`) through `services/sync` (`MESSAGE_BOARD_EVENT = 101`).
- **Undoable CRDT AI Batches**: Commits every AI operation in one atomic transaction via `POST /internal/boards/:boardId/ai-apply` (`origin = 'ai-facilitator'`, broadcast over `MESSAGE_AI_BATCH = 100`), making every AI generation 1-click undoable across collaborators.
- **3 AI Modes**:
  1. **Cluster Sticky Notes (`cluster`)**: Groups selected or board-wide sticky notes into labelled pastel theme frames arranged in a 2-column grid.
  2. **Text to Diagram (`diagram`)**: Synthesizes architecture/workflow graphs and auto-positions `ellipse`, `rect`, `sticky`, and edge-snapped `connector` nodes inside a titled `frame` via `@dagrejs/dagre`.
  3. **Board Summary & Action Items (`summarize`)**: Generates an executive overview, themes, decisions, and priority-colored action item sticky notes in an unoccupied area of the canvas.
