import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { performance } from 'node:perf_hooks';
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
const pgMod = await importFromSync('pg');
const { Pool } = pgMod.default || pgMod;

const API_BASE = process.env.API_BASE_URL || 'http://localhost:8080';
const SYNC_WS_BASE = process.env.SYNC_WS_URL || 'ws://localhost:4000';
const DATABASE_URL =
  process.env.DATABASE_URL ||
  'postgresql://mirro:mirro_secret@localhost:5432/mirro';

const MESSAGE_SYNC = 0;
const MESSAGE_BOARD_EVENT = 101;

function pass(msg) {
  console.log(`[PASS] ${msg}`);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForCondition(predicate, timeoutMs = 8000, intervalMs = 50) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) return true;
    await sleep(intervalMs);
  }
  return predicate();
}

function connectYjsClient(boardId, token, expectedInitialSize = null) {
  return new Promise((resolve, reject) => {
    const doc = new Y.Doc();
    const events = [];
    const ws = new WebSocket(
      `${SYNC_WS_BASE}/${boardId}?token=${encodeURIComponent(token)}`
    );
    let synced = false;

    const checkSynced = (syncMessageType) => {
      const yObjects = doc.getMap('objects');
      const sizeSatisfied =
        expectedInitialSize === null || yObjects.size === expectedInitialSize;
      if (
        !synced &&
        (syncMessageType === syncProtocol.messageYjsSyncStep2 ||
          syncMessageType === syncProtocol.messageYjsUpdate) &&
        sizeSatisfied
      ) {
        synced = true;
        resolve({ ws, doc, events });
      }
    };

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
        checkSynced(syncMessageType);
      } else if (messageType === MESSAGE_BOARD_EVENT) {
        const jsonStr = decoding.readVarString(decoder);
        events.push(JSON.parse(jsonStr));
      }
    });

    doc.on('update', (update, origin) => {
      if (origin === 'remote') return;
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
        reject(new Error('Timed out waiting for Yjs WebSocket sync'));
      }
    }, 10000);
  });
}

console.log('================================================================');
console.log(' Mirro Day 4 Verification: Versions, Comments, & 2,000-Obj Perf');
console.log(` Core API : ${API_BASE}`);
console.log(` Sync WS  : ${SYNC_WS_BASE}`);
console.log('================================================================');

const pool = new Pool({ connectionString: DATABASE_URL });

try {
  // =========================================================================
  // PART 1: Version History & Live Forward CRDT Diff Restore
  // =========================================================================
  const eval1Res = await fetch(`${API_BASE}/api/eval/session`, {
    method: 'POST',
  });
  assert.equal(eval1Res.status, 200);
  const {
    board_id: boardId,
    owner_token: ownerToken,
    editor_token: editorToken,
    commenter_token: commenterToken,
    viewer_token: viewerToken,
  } = await eval1Res.json();
  pass(`Created eval session #1 for board ${boardId}`);

  // Create 3 initial objects
  const createdOriginal = [];
  for (let i = 1; i <= 3; i++) {
    const res = await fetch(`${API_BASE}/api/boards/${boardId}/objects`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${ownerToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        type: 'sticky',
        x: i * 120,
        y: 100,
        text: `Original v1 Sticky #${i}`,
      }),
    });
    assert.ok(res.status === 200 || res.status === 201);
    createdOriginal.push(await res.json());
  }
  const originalIds = createdOriginal.map((o) => o.id).sort();

  // Save Version "v1"
  const saveV1Res = await fetch(`${API_BASE}/api/boards/${boardId}/versions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${ownerToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ label: 'v1' }),
  });
  assert.equal(saveV1Res.status, 201, 'Saving version v1 must return 201');
  const v1Version = await saveV1Res.json();
  assert.equal(v1Version.label, 'v1');
  pass(`Saved checkpoint version "v1" (${v1Version.id}) with 3 objects`);

  // Connect live Yjs WebSocket client with editor_token
  const liveEditorClient = await connectYjsClient(boardId, editorToken, 3);
  const liveYObjects = liveEditorClient.doc.getMap('objects');
  assert.equal(liveYObjects.size, 3);

  // Add 2 more objects and delete 1 of the original 3 -> board now has 4 objects
  for (let i = 1; i <= 2; i++) {
    const addRes = await fetch(`${API_BASE}/api/boards/${boardId}/objects`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${editorToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        type: 'rect',
        x: 300 + i * 100,
        y: 300,
        text: `Post-v1 Extra Rect #${i}`,
      }),
    });
    assert.ok(addRes.status === 200 || addRes.status === 201);
  }

  const delRes = await fetch(
    `${API_BASE}/api/boards/${boardId}/objects/${createdOriginal[0].id}`,
    {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${editorToken}` },
    }
  );
  assert.equal(delRes.status, 200);

  const reached4 = await waitForCondition(() => liveYObjects.size === 4, 5000);
  assert.ok(reached4, 'Live WS Y.Doc should reflect 4 objects after mutations');
  pass('Mutated board post-v1 (added 2, deleted 1 -> 4 objects live)');

  // Verify viewer_token & commenter_token get 403 on save/restore version
  for (const [role, tok] of [
    ['viewer', viewerToken],
    ['commenter', commenterToken],
  ]) {
    const saveBlocked = await fetch(
      `${API_BASE}/api/boards/${boardId}/versions`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${tok}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ label: 'Blocked' }),
      }
    );
    assert.equal(saveBlocked.status, 403, `${role} save version must be 403`);

    const restoreBlocked = await fetch(
      `${API_BASE}/api/boards/${boardId}/versions/${v1Version.id}/restore`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${tok}` },
      }
    );
    assert.equal(
      restoreBlocked.status,
      403,
      `${role} restore version must be 403`
    );
  }
  pass('Version RBAC: viewer & commenter received 403 on save & restore');

  // Restore "v1" via owner_token
  const restoreRes = await fetch(
    `${API_BASE}/api/boards/${boardId}/versions/${v1Version.id}/restore`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerToken}` },
    }
  );
  assert.equal(restoreRes.status, 200);
  const restoreBody = await restoreRes.json();
  assert.equal(restoreBody.restored, true);

  // Verify live WebSocket Y.Doc immediately restores exact 3 original objects without disconnecting
  const wsRestored = await waitForCondition(() => {
    if (liveYObjects.size !== 3) return false;
    const currentKeys = Array.from(liveYObjects.keys()).sort();
    return JSON.stringify(currentKeys) === JSON.stringify(originalIds);
  }, 5000);
  assert.ok(
    wsRestored,
    `Live WebSocket Y.Doc did not restore exact 3 objects (size=${liveYObjects.size})`
  );

  // Verify GET /api/boards/{board_id}/objects also returns exact 3 original objects
  const getAfterRestore = await fetch(
    `${API_BASE}/api/boards/${boardId}/objects`,
    {
      headers: { Authorization: `Bearer ${viewerToken}` },
    }
  );
  const afterRestoreBody = await getAfterRestore.json();
  const restIds = afterRestoreBody.objects.map((o) => o.id).sort();
  assert.deepEqual(restIds, originalIds);

  // Verify auto-backup version exists in GET /api/boards/{board_id}/versions
  const listVerRes = await fetch(
    `${API_BASE}/api/boards/${boardId}/versions`,
    {
      headers: { Authorization: `Bearer ${viewerToken}` },
    }
  );
  assert.equal(listVerRes.status, 200);
  const versionsList = await listVerRes.json();
  assert.ok(
    versionsList.some((v) =>
      v.label.startsWith('Auto-backup before restoring: v1')
    ),
    'Safety auto-backup version must be present in version list'
  );
  const receivedRestoreEvent = await waitForCondition(
    () => liveEditorClient.events.some((e) => e.type === 'VERSION_RESTORED'),
    3000
  );
  assert.ok(
    receivedRestoreEvent,
    'Live WS client must receive MESSAGE_BOARD_EVENT (101) VERSION_RESTORED'
  );
  pass(
    'Live Forward CRDT Restore: exact 3 original objects restored in both GET /objects and live WebSocket Y.Doc + safety Auto-backup saved + MESSAGE_BOARD_EVENT received'
  );

  // =========================================================================
  // PART 2: Comments, Threads, @Mentions & Real-Time Notifications
  // =========================================================================
  const viewerCommentRes = await fetch(
    `${API_BASE}/api/boards/${boardId}/comments`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${viewerToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ content: 'Viewer blocked' }),
    }
  );
  assert.equal(
    viewerCommentRes.status,
    403,
    'viewer_token must get 403 on POST /comments'
  );
  pass('Comments RBAC: viewer_token blocked with HTTP 403');

  // commenter_token creates a comment anchored to object #2 mentioning @eval-owner
  const targetObjectId = originalIds[0];
  const createCommentRes = await fetch(
    `${API_BASE}/api/boards/${boardId}/comments`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${commenterToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        objectId: targetObjectId,
        content: 'Hi @eval-owner can we refine the copy on this sticky?',
      }),
    }
  );
  assert.equal(
    createCommentRes.status,
    201,
    'commenter_token POST comment must return 201'
  );
  const rootComment = await createCommentRes.json();
  assert.equal(rootComment.objectId, targetObjectId);

  const receivedCommentEvent = await waitForCondition(
    () => liveEditorClient.events.some((e) => e.type === 'COMMENT_CREATED'),
    3000
  );
  assert.ok(
    receivedCommentEvent,
    'Live WS client must receive MESSAGE_BOARD_EVENT COMMENT_CREATED'
  );
  pass(
    `commenter_token created object-anchored comment (${rootComment.id}) mentioning @eval-owner -> HTTP 201`
  );

  // editor_token posts a threaded reply
  const replyRes = await fetch(`${API_BASE}/api/boards/${boardId}/comments`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${editorToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      parentId: rootComment.id,
      content: 'Agreed! Updating it right now.',
    }),
  });
  assert.equal(replyRes.status, 201, 'editor_token reply must return 201');
  const replyComment = await replyRes.json();
  assert.equal(replyComment.parentId, rootComment.id);
  pass(`editor_token posted threaded reply (${replyComment.id}) -> HTTP 201`);

  // owner_token fetches notifications and marks read
  const ownerNotifsRes = await fetch(`${API_BASE}/api/notifications`, {
    headers: { Authorization: `Bearer ${ownerToken}` },
  });
  assert.equal(ownerNotifsRes.status, 200);
  const ownerNotifs = await ownerNotifsRes.json();
  assert.ok(
    ownerNotifs.unreadCount >= 1,
    `Expected owner unreadCount >= 1, got ${ownerNotifs.unreadCount}`
  );
  const mentionNotif = ownerNotifs.notifications.find(
    (n) => n.commentId === rootComment.id
  );
  assert.ok(mentionNotif, 'Owner notification list must contain mention notification');

  const markReadRes = await fetch(
    `${API_BASE}/api/notifications/${mentionNotif.id}/read`,
    {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${ownerToken}` },
    }
  );
  assert.equal(markReadRes.status, 200);
  const markReadBody = await markReadRes.json();
  assert.equal(markReadBody.isRead, true);
  pass(
    `Owner received @mention notification (${mentionNotif.id}, unreadCount=${ownerNotifs.unreadCount}) and marked it read`
  );

  // commenter_token resolves thread
  const resolveRes = await fetch(
    `${API_BASE}/api/boards/${boardId}/comments/${rootComment.id}/resolve`,
    {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${commenterToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ resolved: true }),
    }
  );
  assert.equal(resolveRes.status, 200);
  const resolvedComment = await resolveRes.json();
  assert.equal(resolvedComment.resolved, true);
  pass('commenter_token resolved comment thread -> resolved: true');

  liveEditorClient.ws.close();

  // =========================================================================
  // PART 3: 2,000-Object Seed & Cold Sync / REST Latency Benchmark (< 2000ms)
  // =========================================================================
  const eval2Res = await fetch(`${API_BASE}/api/eval/session`, {
    method: 'POST',
  });
  assert.equal(eval2Res.status, 200);
  const {
    board_id: benchBoardId,
    owner_token: benchOwnerToken,
    viewer_token: benchViewerToken,
  } = await eval2Res.json();

  const seedStart = performance.now();
  const seedRes = await fetch(
    `${API_BASE}/api/eval/boards/${benchBoardId}/seed`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${benchOwnerToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ count: 2000 }),
    }
  );
  assert.equal(seedRes.status, 201, 'Bulk 2,000-object seed must return 201');
  const seedElapsedMs = Math.round(performance.now() - seedStart);
  pass(`Seeded 2,000 objects onto board ${benchBoardId} in ${seedElapsedMs}ms`);

  // Measure fresh WebSocket Y.Doc client connect + full 2,000-object SyncStep2 sync
  const wsBenchStart = performance.now();
  const benchWsClient = await connectYjsClient(
    benchBoardId,
    benchViewerToken,
    2000
  );
  const wsSyncMs = Math.round(performance.now() - wsBenchStart);
  const syncedCount = benchWsClient.doc.getMap('objects').size;
  benchWsClient.ws.close();

  assert.equal(syncedCount, 2000, 'WebSocket client must receive all 2,000 objects');
  assert.ok(
    wsSyncMs < 2000,
    `2,000-object WebSocket sync took ${wsSyncMs}ms (must be < 2000ms)`
  );

  // Measure GET /api/boards/{boardId}/objects for all 2,000 objects
  const restBenchStart = performance.now();
  const get2000Res = await fetch(
    `${API_BASE}/api/boards/${benchBoardId}/objects`,
    {
      headers: { Authorization: `Bearer ${benchViewerToken}` },
    }
  );
  assert.equal(get2000Res.status, 200);
  const get2000Body = await get2000Res.json();
  const restGetMs = Math.round(performance.now() - restBenchStart);

  assert.equal(get2000Body.objects.length, 2000);
  assert.ok(
    restGetMs < 2000,
    `2,000-object GET /objects took ${restGetMs}ms (must be < 2000ms)`
  );

  // Query PostgreSQL snapshot byte size
  const snapSizeRes = await pool.query(
    'SELECT octet_length(snapshot_data) AS bytes, last_update_seq FROM board_snapshots WHERE board_id = $1',
    [benchBoardId]
  );
  assert.equal(snapSizeRes.rows.length, 1);
  const snapshotBytes = Number(snapSizeRes.rows[0].bytes);
  const lastUpdateSeq = Number(snapSizeRes.rows[0].last_update_seq);

  pass(
    `2,000-Object Benchmark: WS full Y.Doc sync = ${wsSyncMs}ms (< 2000ms) | REST GET /objects = ${restGetMs}ms (< 2000ms) | PostgreSQL snapshot = ${snapshotBytes} bytes (${(
      snapshotBytes / 1024
    ).toFixed(1)} KB, seq=${lastUpdateSeq})`
  );

  console.log('================================================================');
  console.log(' ALL DAY 4 VERIFICATION & BENCHMARK CHECKS PASSED!');
  console.log('================================================================');
} finally {
  await pool.end();
}
