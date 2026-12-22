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
const pgMod = await importFromSync('pg');
const { Pool } = pgMod.default || pgMod;

const API_BASE = process.env.API_BASE_URL || 'http://localhost:8080';
const SYNC_WS_BASE = process.env.SYNC_WS_URL || 'ws://localhost:4000';
const DATABASE_URL =
  process.env.DATABASE_URL ||
  'postgresql://mirro:mirro_secret@localhost:5432/mirro';

const MESSAGE_SYNC = 0;

function pass(msg) {
  console.log(`[PASS] ${msg}`);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForCondition(predicate, timeoutMs = 8000, intervalMs = 80) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) return true;
    await sleep(intervalMs);
  }
  return predicate();
}

/**
 * Connects a raw Y.Doc client speaking the standard y-websocket binary protocol.
 */
function connectYjsClient(boardId, token) {
  return new Promise((resolve, reject) => {
    const doc = new Y.Doc();
    const ws = new WebSocket(
      `${SYNC_WS_BASE}/${boardId}?token=${encodeURIComponent(token)}`
    );
    let synced = false;

    ws.on('open', () => {
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, MESSAGE_SYNC);
      syncProtocol.writeSyncStep1(encoder, doc);
      ws.send(encoding.toUint8Array(encoder));
    });

    ws.on('message', (raw) => {
      const bytes =
        raw instanceof Uint8Array
          ? raw
          : new Uint8Array(raw);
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
          syncMessageType === syncProtocol.messageYjsSyncStep2
        ) {
          synced = true;
          resolve({ ws, doc });
        }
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
        reject(new Error('Timed out waiting for initial Yjs SyncStep2'));
      }
    }, 6000);
  });
}

console.log('========================================================');
console.log(' Mirro Day 2 Live CRDT, RBAC & Compaction Verification');
console.log(` Core API : ${API_BASE}`);
console.log(` Sync WS  : ${SYNC_WS_BASE}`);
console.log('========================================================');

const pool = new Pool({ connectionString: DATABASE_URL });

try {
  // 1. Call POST /api/eval/session
  const evalRes = await fetch(`${API_BASE}/api/eval/session`, {
    method: 'POST',
  });
  assert.equal(evalRes.status, 200, 'POST /api/eval/session must return 200');
  const session = await evalRes.json();
  const {
    board_id: boardId,
    owner_token: ownerToken,
    editor_token: editorToken,
    commenter_token: commenterToken,
    viewer_token: viewerToken,
  } = session;
  assert.ok(boardId && ownerToken && editorToken && commenterToken && viewerToken);
  pass(`POST /api/eval/session created board ${boardId}`);

  // 2. REST RBAC Check: viewer & commenter get 403 on POST/PATCH, 200 on GET
  for (const [roleName, token] of [
    ['viewer', viewerToken],
    ['commenter', commenterToken],
  ]) {
    const getRes = await fetch(`${API_BASE}/api/boards/${boardId}/objects`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(getRes.status, 200, `${roleName} GET objects must be 200`);
    const getBody = await getRes.json();
    assert.ok(Array.isArray(getBody.objects), 'GET response must have objects array');
    pass(`REST RBAC: ${roleName} allowed GET /api/boards/${boardId}/objects -> 200`);

    const postRes = await fetch(`${API_BASE}/api/boards/${boardId}/objects`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ type: 'sticky', text: 'Unauthorized note' }),
    });
    assert.equal(postRes.status, 403, `${roleName} POST object must be 403`);
    pass(`REST RBAC: ${roleName} blocked POST /api/boards/${boardId}/objects -> 403`);

    const patchRes = await fetch(
      `${API_BASE}/api/boards/${boardId}/objects/nonexistent-id`,
      {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ text: 'Unauthorized patch' }),
      }
    );
    assert.equal(patchRes.status, 403, `${roleName} PATCH object must be 403`);
    pass(`REST RBAC: ${roleName} blocked PATCH /api/boards/${boardId}/objects/:id -> 403`);
  }

  // 3. Socket RBAC Check: viewer pushes rogue Yjs update -> server drops it!
  const viewerClient = await connectYjsClient(boardId, viewerToken);
  viewerClient.doc.transact(() => {
    const yObjects = viewerClient.doc.getMap('objects');
    const rogue = new Y.Map();
    rogue.set('id', 'rogue-object-1');
    rogue.set('type', 'sticky');
    rogue.set('text', 'Rogue injection attempt');
    yObjects.set('rogue-object-1', rogue);
  }, 'local-rogue');

  await sleep(400);
  viewerClient.ws.close();

  const afterRogueRes = await fetch(`${API_BASE}/api/boards/${boardId}/objects`, {
    headers: { Authorization: `Bearer ${ownerToken}` },
  });
  assert.equal(afterRogueRes.status, 200);
  const afterRogueBody = await afterRogueRes.json();
  assert.equal(
    afterRogueBody.objects.length,
    0,
    'Rogue Yjs update from viewer socket must be dropped by server'
  );
  pass('Socket RBAC: rogue Yjs update from viewer_token dropped; board has 0 objects');

  // 4. Live REST-to-WebSocket Bridge: editor WS connected + 20 concurrent POSTs
  const editorClient = await connectYjsClient(boardId, editorToken);
  const editorYObjects = editorClient.doc.getMap('objects');

  const types = ['sticky', 'rect', 'ellipse', 'text', 'frame', 'connector'];
  const createPromises = Array.from({ length: 20 }, (_, i) => {
    const tok = i % 2 === 0 ? ownerToken : editorToken;
    const objType = types[i % types.length];
    return fetch(`${API_BASE}/api/boards/${boardId}/objects`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tok}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        type: objType,
        x: 100 + i * 10,
        y: 200 + i * 5,
        w: 220,
        h: 140,
        text: `Concurrent Item #${i + 1}`,
        customTag: `batch-${i}`,
      }),
    }).then(async (res) => {
      assert.ok(
        res.status === 200 || res.status === 201,
        `Concurrent POST #${i + 1} failed with ${res.status}`
      );
      const data = await res.json();
      assert.ok(data.id, 'POST response must contain top-level id');
      return data;
    });
  });

  const createdItems = await Promise.all(createPromises);
  assert.equal(createdItems.length, 20);

  const wsReceivedAll20 = await waitForCondition(
    () => editorYObjects.size === 20,
    6000
  );
  assert.ok(
    wsReceivedAll20,
    `Expected live WebSocket Y.Doc to have 20 objects, got ${editorYObjects.size}`
  );

  const get20Res = await fetch(`${API_BASE}/api/boards/${boardId}/objects`, {
    headers: { Authorization: `Bearer ${viewerToken}` },
  });
  const get20Body = await get20Res.json();
  assert.equal(
    get20Body.objects.length,
    20,
    `Expected GET objects to return 20 objects, got ${get20Body.objects.length}`
  );
  pass(
    'Live REST-to-WebSocket Bridge: 20 concurrent POSTs synced to both GET /objects and live WebSocket Y.Doc with 0 lost writes'
  );

  // 5. PATCH Check: partial update of text & x preserves y, w, h, type, customTag & syncs live to WS
  const target = createdItems[0];
  const patchTargetRes = await fetch(
    `${API_BASE}/api/boards/${boardId}/objects/${target.id}`,
    {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${editorToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        text: 'Patched Live Title',
        x: 999,
      }),
    }
  );
  assert.equal(patchTargetRes.status, 200, 'PATCH object must return 200');
  const patchedObj = await patchTargetRes.json();
  assert.equal(patchedObj.text, 'Patched Live Title');
  assert.equal(patchedObj.x, 999);
  assert.equal(patchedObj.y, 200);
  assert.equal(patchedObj.w, 220);
  assert.equal(patchedObj.h, 140);
  assert.equal(patchedObj.type, 'sticky');
  assert.equal(patchedObj.customTag, 'batch-0');

  const wsPatched = await waitForCondition(() => {
    const yItem = editorYObjects.get(target.id);
    return (
      yItem &&
      yItem.get('text') === 'Patched Live Title' &&
      yItem.get('x') === 999 &&
      yItem.get('y') === 200 &&
      yItem.get('w') === 220 &&
      yItem.get('h') === 140
    );
  }, 5000);
  assert.ok(wsPatched, 'Live WebSocket Y.Map did not reflect partial PATCH');
  pass(
    'Partial PATCH: updated text & x while preserving y, w, h, type, customTag and synced instantaneously over WebSocket'
  );

  // 6. Compaction Check: send 35 more updates (total 20 + 1 + 35 = 56 >= 50 threshold)
  for (let i = 1; i <= 35; i++) {
    editorClient.doc.transact(() => {
      const yItem = editorYObjects.get(target.id);
      yItem.set('x', 1000 + i);
      yItem.set('updatedAt', Date.now());
    }, 'editor-burst');
  }

  // Wait for serialized Postgres writes + compaction transaction to finish
  const compacted = await waitForCondition(async () => {
    const snapRes = await pool.query(
      'SELECT octet_length(snapshot_data) AS bytes, last_update_seq FROM board_snapshots WHERE board_id = $1',
      [boardId]
    );
    const updRes = await pool.query(
      'SELECT COUNT(*)::int AS cnt FROM board_updates WHERE board_id = $1',
      [boardId]
    );
    return (
      snapRes.rows.length === 1 &&
      Number(snapRes.rows[0].bytes) > 0 &&
      Number(snapRes.rows[0].last_update_seq) > 0 &&
      Number(updRes.rows[0].cnt) < 50
    );
  }, 8000);

  const finalSnap = await pool.query(
    'SELECT snapshot_data, octet_length(snapshot_data) AS bytes, last_update_seq FROM board_snapshots WHERE board_id = $1',
    [boardId]
  );
  const finalUpdates = await pool.query(
    'SELECT seq, update_data FROM board_updates WHERE board_id = $1 ORDER BY seq ASC',
    [boardId]
  );

  assert.ok(
    compacted,
    `Compaction did not trigger as expected: snapshots=${finalSnap.rows.length}, remainingUpdates=${finalUpdates.rows.length}`
  );
  pass(
    `PostgreSQL Compaction: board_snapshots bytes=${finalSnap.rows[0].bytes}, last_update_seq=${finalSnap.rows[0].last_update_seq}, remaining board_updates=${finalUpdates.rows.length} (< 50)`
  );

  // 7. Cold Restart Reconstruction Check: rebuild a fresh Y.Doc directly from Postgres snapshot + delta updates
  const coldReconstructedDoc = new Y.Doc();
  Y.applyUpdate(
    coldReconstructedDoc,
    new Uint8Array(finalSnap.rows[0].snapshot_data)
  );
  for (const row of finalUpdates.rows) {
    Y.applyUpdate(coldReconstructedDoc, new Uint8Array(row.update_data));
  }
  const reconstructedObjects = coldReconstructedDoc.getMap('objects');
  assert.equal(
    reconstructedObjects.size,
    20,
    'Cold reconstructed Y.Doc must contain all 20 objects'
  );
  assert.equal(
    reconstructedObjects.get(target.id).get('x'),
    1035,
    'Cold reconstructed Y.Doc must reflect final x=1035 after 35 updates'
  );
  pass(
    'Cold Restart Persistence: fresh Y.Doc reconstructed from board_snapshots + remaining board_updates matches exact final state (20 objects, x=1035)'
  );

  editorClient.ws.close();

  console.log('========================================================');
  console.log(' ALL DAY 2 VERIFICATION CHECKS PASSED!');
  console.log('========================================================');
} finally {
  await pool.end();
}
