import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import path from 'node:path';

const requireFromSync = createRequire(
  new URL('../services/sync/package.json', import.meta.url)
);

async function importFromSync(specifier) {
  const resolved = requireFromSync.resolve(specifier);
  return import(pathToFileURL(resolved).href);
}

const wsMod = await importFromSync('ws');
const WebSocket = wsMod.WebSocket || wsMod.default;
const Y = await importFromSync('yjs');
const syncProtocol = await importFromSync('y-protocols/sync');
const encoding = await importFromSync('lib0/encoding');
const decoding = await importFromSync('lib0/decoding');

const API_BASE = process.env.API_BASE_URL || 'http://localhost:8080';
const SYNC_WS_1 = process.env.SYNC_WS_URL || 'ws://localhost:4000';
const SYNC_WS_2 = 'ws://localhost:4002';
const SYNC_HTTP_2 = 'http://localhost:4002';
const AI_WORKER_BASE = process.env.AI_WORKER_URL || 'http://localhost:4001';
const INTERNAL_SECRET =
  process.env.INTERNAL_API_SECRET || 'mirro-internal-service-secret-2026';

const MESSAGE_SYNC = 0;
const MESSAGE_AI_BATCH = 100;
const MESSAGE_BOARD_EVENT = 101;

function pass(msg) {
  console.log(`[PASS] ${msg}`);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForCondition(predicate, timeoutMs = 35000, intervalMs = 80) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) return true;
    await sleep(intervalMs);
  }
  return predicate();
}

function readObjects(doc) {
  const map = doc.getMap('objects');
  const out = [];
  map.forEach((v) => {
    if (v && typeof v.toJSON === 'function') out.push(v.toJSON());
  });
  return out;
}

function connectClient(wsBase, boardId, token, label) {
  return new Promise((resolve, reject) => {
    const doc = new Y.Doc();
    const yObjects = doc.getMap('objects');
    const undoManager = new Y.UndoManager(yObjects, {
      trackedOrigins: new Set(['local', 'ai-facilitator']),
      captureTimeout: 500,
    });
    const events = [];
    let aiBatches = 0;
    let synced = false;

    const ws = new WebSocket(
      `${wsBase}/${boardId}?token=${encodeURIComponent(token)}`
    );

    ws.on('open', () => {
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, MESSAGE_SYNC);
      syncProtocol.writeSyncStep1(encoder, doc);
      ws.send(encoding.toUint8Array(encoder));
    });

    ws.on('message', (raw) => {
      const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
      const decoder = decoding.createDecoder(bytes);
      const msgType = decoding.readVarUint(decoder);

      if (msgType === MESSAGE_SYNC) {
        const encoder = encoding.createEncoder();
        encoding.writeVarUint(encoder, MESSAGE_SYNC);
        const syncType = syncProtocol.readSyncMessage(
          decoder,
          encoder,
          doc,
          'remote'
        );
        if (encoding.length(encoder) > 1 && ws.readyState === WebSocket.OPEN) {
          ws.send(encoding.toUint8Array(encoder));
        }
        if (
          !synced &&
          (syncType === syncProtocol.messageYjsSyncStep2 ||
            syncType === syncProtocol.messageYjsUpdate)
        ) {
          synced = true;
          resolve({
            label,
            ws,
            doc,
            yObjects,
            undoManager,
            events,
            getAiBatches: () => aiBatches,
          });
        }
      } else if (msgType === MESSAGE_AI_BATCH) {
        const update = decoding.readVarUint8Array(decoder);
        aiBatches += 1;
        undoManager.stopCapturing();
        Y.applyUpdate(doc, update, 'ai-facilitator');
        undoManager.stopCapturing();
      } else if (msgType === MESSAGE_BOARD_EVENT) {
        const rawJson = decoding.readVarString(decoder);
        events.push(JSON.parse(rawJson));
      }
    });

    doc.on('update', (update, origin) => {
      if (origin === 'remote' || origin === 'ai-facilitator') return;
      if (ws.readyState === WebSocket.OPEN) {
        const encoder = encoding.createEncoder();
        encoding.writeVarUint(encoder, MESSAGE_SYNC);
        syncProtocol.writeUpdate(encoder, update);
        ws.send(encoding.toUint8Array(encoder));
      }
    });

    ws.on('error', (err) => {
      if (!synced) reject(err);
    });

    setTimeout(() => {
      if (!synced) {
        ws.close();
        reject(new Error(`Sync timeout for ${label} at ${wsBase}`));
      }
    }, 10000);
  });
}

async function waitForJob(boardId, jobId, token) {
  let finalJob = null;
  const done = await waitForCondition(async () => {
    const res = await fetch(`${API_BASE}/api/boards/${boardId}/ai/jobs/${jobId}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.status !== 200) return false;
    const data = await res.json();
    if (data.status === 'completed' || data.status === 'failed') {
      finalJob = data;
      return true;
    }
    return false;
  }, 45000, 200);
  assert.equal(done, true, `Timed out waiting for AI job ${jobId}`);
  if (finalJob.status === 'failed') {
    throw new Error(`AI job ${jobId} failed: ${finalJob.error || finalJob.message}`);
  }
  return finalJob;
}

console.log('================================================================');
console.log(' Mirro Day 6 Verification: Live Gemini, Critique, 6-Client & Scale');
console.log('================================================================');

const workerHealth = await (await fetch(`${AI_WORKER_BASE}/health`)).json();
pass(
  `AI Worker healthy (geminiConfigured=${workerHealth.geminiConfigured}, model=${workerHealth.model})`
);

const evalRes = await fetch(`${API_BASE}/api/eval/session`, { method: 'POST' });
assert.equal(evalRes.status, 200);
const {
  board_id: boardId,
  owner_token: ownerToken,
  editor_token: editorToken,
  viewer_token: viewerToken,
} = await evalRes.json();
pass(`Created eval session for board ${boardId}`);

// =========================================================================
// TEST 1: Live Gemini Developer API Verification (Text-to-Diagram)
// =========================================================================
const diagRes = await fetch(`${API_BASE}/api/boards/${boardId}/ai/diagram`, {
  method: 'POST',
  headers: {
    Authorization: `Bearer ${ownerToken}`,
    'Content-Type': 'application/json',
  },
  body: JSON.stringify({ prompt: 'Draw the architecture of a URL shortener' }),
});
assert.equal(diagRes.status, 202);
const diagQueued = await diagRes.json();
const diagJob = await waitForJob(boardId, diagQueued.jobId, ownerToken);
console.log(
  `[INFO] Diagram job result: usedFallback=${diagJob.result?.usedFallback}, nodes=${diagJob.result?.nodeCount}, edges=${diagJob.result?.edgeCount}`
);
assert.ok(diagJob.result?.nodeCount >= 3, 'Expected >=3 diagram nodes');
pass(
  `Live Text-to-Diagram completed (usedFallback=${diagJob.result?.usedFallback})`
);

// =========================================================================
// TEST 2: Bonus 1 — AI System Design Critique Leaving Real Comments
// =========================================================================
const critRes = await fetch(`${API_BASE}/api/boards/${boardId}/ai/critique`, {
  method: 'POST',
  headers: {
    Authorization: `Bearer ${editorToken}`,
    'Content-Type': 'application/json',
  },
  body: JSON.stringify({}),
});
assert.equal(critRes.status, 202);
const critQueued = await critRes.json();
const critJob = await waitForJob(boardId, critQueued.jobId, editorToken);
console.log(
  `[INFO] Critique job result: usedFallback=${critJob.result?.usedFallback}, modelUsed=${critJob.result?.modelUsed}, commentCount=${critJob.result?.commentCount}`
);

const commentsRes = await fetch(`${API_BASE}/api/boards/${boardId}/comments`, {
  headers: { Authorization: `Bearer ${viewerToken}` },
});
assert.equal(commentsRes.status, 200);
const comments = await commentsRes.json();
const aiComments = comments.filter((c) =>
  String(c.content || '').startsWith('[AI Architect')
);
assert.ok(
  aiComments.length >= 2,
  `Expected >=2 AI Architect review comments, got ${aiComments.length}`
);
const anchoredCount = aiComments.filter((c) => Boolean(c.objectId)).length;
pass(
  `AI Critique verified: ${aiComments.length} real comments posted (${anchoredCount} anchored to diagram shapes, usedFallback=${critJob.result?.usedFallback})`
);

// =========================================================================
// TEST 3: 6-Browser Concurrent Editing Stress Test + REST Mutations
// =========================================================================
const stressEval = await (
  await fetch(`${API_BASE}/api/eval/session`, { method: 'POST' })
).json();
const sBoard = stressEval.board_id;
const sOwner = stressEval.owner_token;
const sEditor = stressEval.editor_token;

const clients = await Promise.all([
  connectClient(SYNC_WS_1, sBoard, sOwner, 'browser-1-owner'),
  connectClient(SYNC_WS_1, sBoard, sEditor, 'browser-2-editor'),
  connectClient(SYNC_WS_1, sBoard, sEditor, 'browser-3-editor'),
  connectClient(SYNC_WS_1, sBoard, sEditor, 'browser-4-editor'),
  connectClient(SYNC_WS_1, sBoard, sEditor, 'browser-5-editor'),
  connectClient(SYNC_WS_1, sBoard, sEditor, 'browser-6-editor'),
]);

try {
  // Each of the 6 browsers creates 4 unique objects locally while 6 concurrent REST POSTs fire!
  const wsExpectedIds = [];
  const restPromises = [];

  clients.forEach((client, ci) => {
    for (let j = 0; j < 4; j++) {
      const id = `stress-ws-${ci}-${j}-${Date.now()}`;
      wsExpectedIds.push(id);
      client.doc.transact(() => {
        const yObj = new Y.Map();
        yObj.set('id', id);
        yObj.set('type', 'sticky');
        yObj.set('x', ci * 220);
        yObj.set('y', j * 170);
        yObj.set('w', 200);
        yObj.set('h', 150);
        yObj.set('text', `Browser ${ci + 1} Note ${j + 1}`);
        yObj.set('color', '#FEF08A');
        yObj.set('zIndex', Date.now() + ci * 10 + j);
        client.yObjects.set(id, yObj);
      }, 'local');
    }
  });

  for (let r = 0; r < 6; r++) {
    restPromises.push(
      fetch(`${API_BASE}/api/boards/${sBoard}/objects`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${r % 2 === 0 ? sOwner : sEditor}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          type: 'rect',
          x: 1500,
          y: r * 120,
          w: 180,
          h: 90,
          text: `REST Object ${r + 1}`,
        }),
      }).then((res) => res.json())
    );
  }

  const restCreated = await Promise.all(restPromises);
  const restIds = restCreated.map((o) => o.id);
  const totalExpected = wsExpectedIds.length + restIds.length; // 24 + 6 = 30

  // Fire concurrent PATCHes against the REST objects
  await Promise.all(
    restIds.map((rid, idx) =>
      fetch(`${API_BASE}/api/boards/${sBoard}/objects/${rid}`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${sEditor}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ x: 1650 + idx * 10, text: `Patched REST ${idx + 1}` }),
      })
    )
  );

  const converged = await waitForCondition(
    () =>
      clients.every(
        (c) =>
          c.yObjects.size === totalExpected &&
          restIds.every(
            (rid) =>
              c.yObjects.get(rid)?.get('text')?.startsWith('Patched REST ')
          )
      ),
    10000,
    80
  );
  assert.equal(converged, true, 'All 6 browsers did not converge on all 30 objects & patches');
  pass(
    `6-Browser concurrent stress test converged: all 6 clients + REST hold exact ${totalExpected} objects with 0 lost writes`
  );
} finally {
  clients.forEach((c) => c.ws.close());
}

// =========================================================================
// TEST 4: Bonus 3 — 2-Instance Redis Pub/Sub Scaling (sync-1:4000 <-> sync-2:4002)
// =========================================================================
const syncDir = path.resolve('services/sync');
const sync2Proc = spawn(
  process.platform === 'win32' ? 'npx.cmd' : 'npx',
  ['tsx', 'src/index.ts'],
  {
    cwd: syncDir,
    shell: process.platform === 'win32',
    env: {
      ...process.env,
      PORT: '4002',
      SYNC_PORT: '4002',
      INSTANCE_ID: 'sync-2',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  }
);

try {
  const sync2Ready = await waitForCondition(async () => {
    try {
      const r = await fetch(`${SYNC_HTTP_2}/health`);
      if (r.status !== 200) return false;
      const body = await r.json();
      return body.instanceId === 'sync-2';
    } catch {
      return false;
    }
  }, 15000, 200);
  assert.equal(sync2Ready, true, 'Temporary sync-2 instance did not become healthy on :4002');
  pass('Started second Sync Server instance (INSTANCE_ID=sync-2) on port 4002');

  const scaleEval = await (
    await fetch(`${API_BASE}/api/eval/session`, { method: 'POST' })
  ).json();
  const c1 = await connectClient(
    SYNC_WS_1,
    scaleEval.board_id,
    scaleEval.owner_token,
    'client-on-sync-1'
  );
  const c2 = await connectClient(
    SYNC_WS_2,
    scaleEval.board_id,
    scaleEval.editor_token,
    'client-on-sync-2'
  );

  try {
    // 4a. Live object edit on sync-1 arrives on sync-2 via Redis Pub/Sub
    const crossId = `redis-cross-${Date.now()}`;
    c1.doc.transact(() => {
      const yObj = new Y.Map();
      yObj.set('id', crossId);
      yObj.set('type', 'sticky');
      yObj.set('x', 123);
      yObj.set('y', 456);
      yObj.set('w', 200);
      yObj.set('h', 150);
      yObj.set('text', 'Created on sync-1');
      yObj.set('color', '#DBEAFE');
      yObj.set('zIndex', Date.now());
      c1.yObjects.set(crossId, yObj);
    }, 'local');

    const syncedEdit = await waitForCondition(
      () => c2.yObjects.get(crossId)?.get('text') === 'Created on sync-1',
      6000,
      60
    );
    assert.equal(syncedEdit, true, 'Object edit did not relay from sync-1 to sync-2');
    pass('Redis Pub/Sub relayed live Yjs object edit from sync-1 (:4000) -> sync-2 (:4002)');

    // 4b. Undoable AI batch applied on sync-1 relays via channel 100 to sync-2!
    const aiId = `redis-ai-${Date.now()}`;
    const applyRes = await fetch(
      `http://localhost:4000/internal/boards/${scaleEval.board_id}/ai-apply`,
      {
        method: 'POST',
        headers: {
          'X-Internal-Secret': INTERNAL_SECRET,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          creates: [
            {
              id: aiId,
              type: 'rect',
              x: 400,
              y: 200,
              w: 220,
              h: 100,
              text: 'Cross-Instance AI Node',
            },
          ],
        }),
      }
    );
    assert.equal(applyRes.status, 200);

    const aiRelayed = await waitForCondition(
      () => c2.yObjects.has(aiId) && c2.getAiBatches() >= 1,
      6000,
      60
    );
    assert.equal(aiRelayed, true, 'AI batch did not relay over MESSAGE_AI_BATCH=100 to sync-2');
    pass('Redis Pub/Sub relayed undoable MESSAGE_AI_BATCH=100 from sync-1 -> sync-2');

    // Client on sync-2 undoes the AI node in ONE step and sync-1 observes the removal!
    c2.undoManager.undo();
    const aiUndoneAcrossInstances = await waitForCondition(
      () => !c1.yObjects.has(aiId) && !c2.yObjects.has(aiId),
      6000,
      60
    );
    assert.equal(
      aiUndoneAcrossInstances,
      true,
      'Single-step undo on sync-2 did not revert AI node on sync-1'
    );
    pass('Cross-instance single-step undo verified: c2 (sync-2) reverted AI node on c1 (sync-1)!');

    // 4c. Live board event (MESSAGE_BOARD_EVENT = 101) relays from sync-1 -> sync-2
    await fetch(
      `http://localhost:4000/internal/boards/${scaleEval.board_id}/events`,
      {
        method: 'POST',
        headers: {
          'X-Internal-Secret': INTERNAL_SECRET,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          type: 'COMMENT_CREATED',
          boardId: scaleEval.board_id,
          commentId: 'cross-instance-comment-1',
        }),
      }
    );
    const eventRelayed = await waitForCondition(
      () => c2.events.some((e) => e.commentId === 'cross-instance-comment-1'),
      6000,
      60
    );
    assert.equal(eventRelayed, true, 'MESSAGE_BOARD_EVENT=101 did not relay across instances');
    pass('Redis Pub/Sub relayed live MESSAGE_BOARD_EVENT=101 from sync-1 -> sync-2');
  } finally {
    c1.ws.close();
    c2.ws.close();
  }
} finally {
  if (sync2Proc.pid) {
    if (process.platform === 'win32') {
      spawn('taskkill', ['/pid', String(sync2Proc.pid), '/f', '/t']);
    } else {
      sync2Proc.kill('SIGTERM');
    }
  }
}

console.log('================================================================');
console.log(' ALL DAY 6 VERIFICATION & STRESS TESTS PASSED 100%!');
console.log('================================================================');
