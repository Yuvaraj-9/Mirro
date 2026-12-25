import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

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
const SYNC_WS_BASE = process.env.SYNC_WS_URL || 'ws://localhost:4000';
const AI_WORKER_BASE = process.env.AI_WORKER_URL || 'http://localhost:4001';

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

function readDocObjects(doc) {
  const yObjects = doc.getMap('objects');
  const list = [];
  yObjects.forEach((val) => {
    if (val && typeof val.toJSON === 'function') {
      list.push(val.toJSON());
    }
  });
  return list;
}

function connectUndoAwareYjsClient(boardId, token, label) {
  return new Promise((resolve, reject) => {
    const doc = new Y.Doc();
    const yObjects = doc.getMap('objects');
    const undoManager = new Y.UndoManager(yObjects, {
      trackedOrigins: new Set(['local', 'ai-facilitator']),
      captureTimeout: 500,
    });

    const events = [];
    let aiBatchCount = 0;
    let synced = false;

    const ws = new WebSocket(
      `${SYNC_WS_BASE}/${boardId}?token=${encodeURIComponent(token)}`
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
      const messageType = decoding.readVarUint(decoder);

      if (messageType === MESSAGE_SYNC) {
        const encoder = encoding.createEncoder();
        encoding.writeVarUint(encoder, MESSAGE_SYNC);
        const syncMessageType = syncProtocol.readSyncMessage(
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
          (syncMessageType === syncProtocol.messageYjsSyncStep2 ||
            syncMessageType === syncProtocol.messageYjsUpdate)
        ) {
          synced = true;
          resolve({
            label,
            ws,
            doc,
            yObjects,
            undoManager,
            events,
            getAiBatchCount: () => aiBatchCount,
          });
        }
      } else if (messageType === MESSAGE_AI_BATCH) {
        const update = decoding.readVarUint8Array(decoder);
        aiBatchCount += 1;
        undoManager.stopCapturing();
        Y.applyUpdate(doc, update, 'ai-facilitator');
        undoManager.stopCapturing();
      } else if (messageType === MESSAGE_BOARD_EVENT) {
        const jsonStr = decoding.readVarString(decoder);
        events.push(JSON.parse(jsonStr));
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
        reject(new Error(`Timed out waiting for Yjs WebSocket sync (${label})`));
      }
    }, 10000);
  });
}

async function waitForJobCompletion(boardId, jobId, token, wsClient) {
  let finalJob = null;
  const completed = await waitForCondition(async () => {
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
  }, 40000, 150);

  assert.equal(completed, true, `Timed out waiting for AI job ${jobId}`);
  assert.ok(finalJob, `Missing job status payload for ${jobId}`);
  if (finalJob.status === 'failed') {
    throw new Error(`AI job ${jobId} failed: ${finalJob.error || finalJob.message}`);
  }

  // Also ensure the WebSocket client observed AI_JOB_PROGRESS completed event
  await waitForCondition(
    () =>
      wsClient.events.some(
        (e) =>
          e.type === 'AI_JOB_PROGRESS' &&
          e.jobId === jobId &&
          e.status === 'completed'
      ),
    5000,
    50
  );

  return finalJob;
}

console.log('================================================================');
console.log(' Mirro Day 5 Verification: Async AI Facilitator & Cross-User Undo');
console.log(` Core API  : ${API_BASE}`);
console.log(` Sync WS   : ${SYNC_WS_BASE}`);
console.log(` AI Worker : ${AI_WORKER_BASE}`);
console.log('================================================================');

const healthRes = await fetch(`${AI_WORKER_BASE}/health`);
assert.equal(healthRes.status, 200, 'AI Worker /health did not return 200');
const healthBody = await healthRes.json();
pass(
  `AI Worker healthy (geminiConfigured=${healthBody.geminiConfigured})`
);

const evalRes = await fetch(`${API_BASE}/api/eval/session`, { method: 'POST' });
assert.equal(evalRes.status, 200, 'POST /api/eval/session failed');
const {
  board_id: boardId,
  owner_token: ownerToken,
  editor_token: editorToken,
  commenter_token: commenterToken,
  viewer_token: viewerToken,
} = await evalRes.json();
pass(`Created eval session for board ${boardId}`);

// =========================================================================
// 0. RBAC Enforcement Check (viewer & commenter MUST get 403)
// =========================================================================
for (const [roleName, token] of [
  ['viewer', viewerToken],
  ['commenter', commenterToken],
]) {
  for (const [path, body] of [
    ['/ai/cluster', {}],
    ['/ai/diagram', { prompt: 'URL shortener' }],
    ['/ai/summarize', {}],
  ]) {
    const res = await fetch(`${API_BASE}/api/boards/${boardId}${path}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    assert.equal(
      res.status,
      403,
      `Expected 403 for ${roleName} on ${path}, got ${res.status}`
    );
  }
}
pass('RBAC verified: viewer and commenter blocked with HTTP 403 on all AI endpoints');

// Connect TWO live WebSocket collaborators: owner & editor
const ownerClient = await connectUndoAwareYjsClient(boardId, ownerToken, 'owner');
const editorClient = await connectUndoAwareYjsClient(boardId, editorToken, 'editor');
pass('Connected live Yjs WebSocket clients for BOTH owner and editor');

try {
  // =========================================================================
  // TEST 1: Text-to-Diagram + Cross-User Single-Step Undo & Redo
  // =========================================================================
  const diagEnqueueRes = await fetch(`${API_BASE}/api/boards/${boardId}/ai/diagram`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${ownerToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ prompt: 'draw the architecture of a URL shortener' }),
  });
  assert.equal(diagEnqueueRes.status, 202, 'Expected HTTP 202 from /ai/diagram');
  const diagQueued = await diagEnqueueRes.json();
  assert.ok(diagQueued.jobId, 'Missing jobId from /ai/diagram');
  pass(`Enqueued Text-to-Diagram job (${diagQueued.jobId}) -> HTTP 202`);

  const diagJob = await waitForJobCompletion(
    boardId,
    diagQueued.jobId,
    ownerToken,
    editorClient
  );

  const progressStages = editorClient.events
    .filter((e) => e.type === 'AI_JOB_PROGRESS' && e.jobId === diagQueued.jobId)
    .map((e) => e.status);
  assert.ok(
    progressStages.includes('completed'),
    `Expected completed progress stage on WS 101, got: ${progressStages.join(', ')}`
  );
  pass(
    `Received live AI_JOB_PROGRESS events on channel 101: [${[...new Set(progressStages)].join(' -> ')}] (usedFallback=${diagJob.result?.usedFallback})`
  );

  // Wait for MESSAGE_AI_BATCH = 100 to arrive on BOTH clients
  const bothReceivedDiagram = await waitForCondition(
    () =>
      ownerClient.getAiBatchCount() >= 1 &&
      editorClient.getAiBatchCount() >= 1 &&
      ownerClient.yObjects.size > 0 &&
      ownerClient.yObjects.size === editorClient.yObjects.size,
    6000
  );
  assert.equal(bothReceivedDiagram, true, 'Both WS clients did not receive AI diagram batch');

  const diagramObjects = readDocObjects(editorClient.doc);
  const diagramCount = diagramObjects.length;
  const diagramFrames = diagramObjects.filter((o) => o.type === 'frame');
  const diagramConnectors = diagramObjects.filter((o) => o.type === 'connector');
  const diagramShapes = diagramObjects.filter(
    (o) => o.type !== 'frame' && o.type !== 'connector'
  );
  const shapeIdSet = new Set(diagramShapes.map((s) => s.id));

  assert.ok(diagramFrames.length >= 1, 'Expected outer diagram frame');
  assert.ok(diagramShapes.length >= 4, `Expected >=4 diagram nodes, got ${diagramShapes.length}`);
  assert.ok(diagramConnectors.length >= 3, `Expected >=3 connectors, got ${diagramConnectors.length}`);
  for (const conn of diagramConnectors) {
    assert.ok(
      shapeIdSet.has(conn.fromId) && shapeIdSet.has(conn.toId),
      `Connector ${conn.id} has invalid endpoints (${conn.fromId} -> ${conn.toId})`
    );
  }
  pass(
    `Both WS clients received ${diagramCount} diagram objects via MESSAGE_AI_BATCH=100 (${diagramFrames.length} frame, ${diagramShapes.length} nodes, ${diagramConnectors.length} valid connectors)`
  );

  // CRITICAL: Have EDITOR (who did NOT trigger the AI job!) undo in ONE step!
  assert.ok(
    editorClient.undoManager.undoStack.length > 0,
    'Editor undoStack should contain the ai-facilitator batch'
  );
  editorClient.undoManager.undo();
  await sleep(450);

  assert.equal(
    ownerClient.yObjects.size,
    0,
    `Expected ownerDoc to revert to 0 objects after editor single-step undo, got ${ownerClient.yObjects.size}`
  );
  const afterUndoRest = await (
    await fetch(`${API_BASE}/api/boards/${boardId}/objects`, {
      headers: { Authorization: `Bearer ${viewerToken}` },
    })
  ).json();
  assert.equal(
    afterUndoRest.objects.length,
    0,
    `Expected REST GET /objects to be 0 after editor undo, got ${afterUndoRest.objects.length}`
  );
  pass(
    'Cross-user single-step Undo verified: editor.undo() reverted entire owner-triggered AI diagram to 0 objects across WS + REST!'
  );

  // Now call editor.redo() ONCE and verify the full diagram returns!
  editorClient.undoManager.redo();
  await sleep(450);
  assert.equal(
    ownerClient.yObjects.size,
    diagramCount,
    `Expected ownerDoc to restore ${diagramCount} objects after editor redo, got ${ownerClient.yObjects.size}`
  );
  assert.equal(
    editorClient.yObjects.size,
    diagramCount,
    `Expected editorDoc to restore ${diagramCount} objects after editor redo`
  );
  pass(
    `Cross-user single-step Redo verified: editor.redo() restored all ${diagramCount} diagram objects across both clients!`
  );

  // =========================================================================
  // TEST 2: Cluster Selected Sticky Notes + Undo Restores Original Coordinates
  // =========================================================================
  const stickySeeds = [
    { text: 'Fix PostgreSQL connection pool exhaustion', x: 100, y: 900 },
    { text: 'Add Redis caching for session lookups', x: 340, y: 900 },
    { text: 'Redesign mobile onboarding flow', x: 580, y: 900 },
    { text: 'Improve dark mode contrast ratios on buttons', x: 100, y: 1100 },
    { text: 'Set up GitHub Actions CI pipeline for staging', x: 340, y: 1100 },
    { text: 'Configure Prometheus latency alerts for P99', x: 580, y: 1100 },
  ];

  const originalCoords = new Map();
  const seededStickyIds = [];

  for (const seed of stickySeeds) {
    const createRes = await fetch(`${API_BASE}/api/boards/${boardId}/objects`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${ownerToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        type: 'sticky',
        text: seed.text,
        x: seed.x,
        y: seed.y,
        w: 200,
        h: 150,
        color: '#FEF08A',
      }),
    });
    assert.ok(
      createRes.status === 200 || createRes.status === 201,
      `Expected 200 or 201 creating sticky, got ${createRes.status}`
    );
    const created = await createRes.json();
    seededStickyIds.push(created.id);
    originalCoords.set(created.id, { x: seed.x, y: seed.y });
  }

  await waitForCondition(
    () => seededStickyIds.every((id) => ownerClient.yObjects.has(id)),
    5000
  );
  const preClusterObjectCount = ownerClient.yObjects.size;
  pass(`Seeded 6 sticky notes for clustering (board total=${preClusterObjectCount})`);

  const clusterEnqueueRes = await fetch(
    `${API_BASE}/api/boards/${boardId}/ai/cluster`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${ownerToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ selectedIds: seededStickyIds }),
    }
  );
  assert.equal(clusterEnqueueRes.status, 202);
  const clusterQueued = await clusterEnqueueRes.json();

  const clusterJob = await waitForJobCompletion(
    boardId,
    clusterQueued.jobId,
    ownerToken,
    ownerClient
  );

  const createdFrameIds = clusterJob.result?.createdIds || [];
  assert.ok(
    createdFrameIds.length >= 2,
    `Expected >=2 theme frames from clustering, got ${createdFrameIds.length}`
  );

  await waitForCondition(
    () => createdFrameIds.every((fid) => ownerClient.yObjects.has(fid)),
    5000
  );

  const postClusterMap = new Map(
    readDocObjects(ownerClient.doc).map((o) => [o.id, o])
  );
  let movedCount = 0;
  for (const sid of seededStickyIds) {
    const sticky = postClusterMap.get(sid);
    assert.ok(sticky, `Sticky ${sid} missing after clustering`);
    assert.ok(
      createdFrameIds.includes(sticky.parentId),
      `Expected sticky ${sid} parentId (${sticky.parentId}) to be one of created theme frames`
    );
    const orig = originalCoords.get(sid);
    if (sticky.x !== orig.x || sticky.y !== orig.y) {
      movedCount += 1;
    }
  }
  assert.ok(movedCount >= 1, 'Expected clustered stickies to reposition into theme grids');
  pass(
    `Cluster Stickies verified: grouped 6 stickies into ${createdFrameIds.length} theme frames (usedFallback=${clusterJob.result?.usedFallback})`
  );

  // Undo the cluster operation once and verify frames vanish AND stickies return to exact original (x, y)!
  ownerClient.undoManager.undo();
  await sleep(450);

  const postClusterUndoMap = new Map(
    readDocObjects(editorClient.doc).map((o) => [o.id, o])
  );
  for (const fid of createdFrameIds) {
    assert.equal(
      postClusterUndoMap.has(fid),
      false,
      `Theme frame ${fid} should be removed after undo()`
    );
  }
  for (const sid of seededStickyIds) {
    const sticky = postClusterUndoMap.get(sid);
    const orig = originalCoords.get(sid);
    assert.ok(sticky, `Sticky ${sid} missing after cluster undo`);
    assert.equal(
      sticky.x,
      orig.x,
      `Sticky ${sid} x (${sticky.x}) did not restore to original ${orig.x}`
    );
    assert.equal(
      sticky.y,
      orig.y,
      `Sticky ${sid} y (${sticky.y}) did not restore to original ${orig.y}`
    );
  }
  pass(
    'Single-step Undo after Cluster verified: all theme frames vanished and all 6 stickies returned to exact original (x, y) coordinates!'
  );

  // =========================================================================
  // TEST 3: Board Summary with Action Items
  // =========================================================================
  const preSummaryCount = ownerClient.yObjects.size;
  const sumEnqueueRes = await fetch(
    `${API_BASE}/api/boards/${boardId}/ai/summarize`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${editorToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({}),
    }
  );
  assert.equal(sumEnqueueRes.status, 202);
  const sumQueued = await sumEnqueueRes.json();

  const sumJob = await waitForJobCompletion(
    boardId,
    sumQueued.jobId,
    viewerToken,
    ownerClient
  );

  const summaryData = sumJob.result?.summary;
  assert.ok(summaryData, 'Expected structured summary in job result');
  assert.ok(
    typeof summaryData.overview === 'string' && summaryData.overview.length > 10,
    'Expected non-empty summary.overview'
  );
  assert.ok(
    Array.isArray(summaryData.actionItems) && summaryData.actionItems.length >= 1,
    'Expected >=1 actionItems in structured summary'
  );

  const summaryCreatedIds = sumJob.result?.createdIds || [];
  assert.ok(
    summaryCreatedIds.length >= 3,
    `Expected summary frame + overview card + action item stickies, got ${summaryCreatedIds.length}`
  );

  await waitForCondition(
    () =>
      ownerClient.yObjects.size === preSummaryCount + summaryCreatedIds.length &&
      summaryCreatedIds.every((id) => editorClient.yObjects.has(id)),
    5000
  );

  const createdSummaryObjs = readDocObjects(ownerClient.doc).filter((o) =>
    summaryCreatedIds.includes(o.id)
  );
  assert.ok(
    createdSummaryObjs.some((o) => o.type === 'frame'),
    'Expected AI Board Summary outer frame on canvas'
  );
  assert.ok(
    createdSummaryObjs.some((o) => o.type === 'sticky'),
    'Expected Action Item sticky notes on canvas'
  );
  pass(
    `Board Summary verified: created ${summaryCreatedIds.length} canvas objects + structured overview & ${summaryData.actionItems.length} action items (usedFallback=${sumJob.result?.usedFallback})`
  );
} finally {
  ownerClient.ws.close();
  editorClient.ws.close();
}

console.log('================================================================');
console.log(' ALL DAY 5 AI FACILITATOR & CRDT UNDO CHECKS PASSED 100%!');
console.log('================================================================');
