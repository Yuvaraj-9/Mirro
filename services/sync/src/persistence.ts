import pg from 'pg';
import * as Y from 'yjs';
import { config } from './config.js';

const { Pool } = pg;

export interface LoadedBoardState {
  latestSeq: number;
  pendingUpdateCount: number;
}

export class PersistenceService {
  public readonly pool: pg.Pool;

  constructor() {
    this.pool = new Pool({
      connectionString: config.DATABASE_URL,
      max: 20,
    });
  }

  async loadBoardIntoDoc(boardId: string, doc: Y.Doc): Promise<LoadedBoardState> {
    const snapshotRes = await this.pool.query<{
      snapshot_data: Buffer;
      last_update_seq: string | number;
    }>(
      'SELECT snapshot_data, last_update_seq FROM board_snapshots WHERE board_id = $1',
      [boardId]
    );

    let lastSeq = 0;
    if (snapshotRes.rows.length > 0) {
      const snapRow = snapshotRes.rows[0];
      if (snapRow.snapshot_data && snapRow.snapshot_data.length > 0) {
        Y.applyUpdate(doc, new Uint8Array(snapRow.snapshot_data), 'db-load');
      }
      lastSeq = Number(snapRow.last_update_seq || 0);
    }

    const updatesRes = await this.pool.query<{
      seq: string | number;
      update_data: Buffer;
    }>(
      'SELECT seq, update_data FROM board_updates WHERE board_id = $1 AND seq > $2 ORDER BY seq ASC',
      [boardId, lastSeq]
    );

    let latestSeq = lastSeq;
    for (const row of updatesRes.rows) {
      if (row.update_data && row.update_data.length > 0) {
        Y.applyUpdate(doc, new Uint8Array(row.update_data), 'db-load');
      }
      latestSeq = Number(row.seq);
    }

    return {
      latestSeq,
      pendingUpdateCount: updatesRes.rows.length,
    };
  }

  async appendUpdate(boardId: string, update: Uint8Array): Promise<number> {
    const res = await this.pool.query<{ seq: string | number }>(
      'INSERT INTO board_updates (board_id, update_data) VALUES ($1, $2) RETURNING seq',
      [boardId, Buffer.from(update)]
    );
    return Number(res.rows[0].seq);
  }

  async compactSnapshot(
    boardId: string,
    snapshotBytes: Uint8Array,
    compactedUpToSeq: number
  ): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `INSERT INTO board_snapshots (board_id, snapshot_data, last_update_seq, updated_at)
         VALUES ($1, $2, $3, NOW())
         ON CONFLICT (board_id) DO UPDATE SET
           snapshot_data = EXCLUDED.snapshot_data,
           last_update_seq = EXCLUDED.last_update_seq,
           updated_at = NOW()`,
        [boardId, Buffer.from(snapshotBytes), compactedUpToSeq]
      );
      await client.query(
        'DELETE FROM board_updates WHERE board_id = $1 AND seq <= $2',
        [boardId, compactedUpToSeq]
      );
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}
