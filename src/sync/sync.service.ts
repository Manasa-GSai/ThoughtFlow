import { Pool } from 'pg';

export interface SyncChange {
  id: string;
  type: 'thought' | 'action_item';
  data: Record<string, unknown>;
  localTimestamp: string;
}

export interface SyncResult {
  applied: AppliedChange[];
  conflicts: ConflictedChange[];
}

export interface AppliedChange {
  id: string;
  type: string;
  serverVersion: Record<string, unknown>;
}

export interface ConflictedChange {
  id: string;
  type: string;
  serverVersion: Record<string, unknown>;
  reason: 'server_newer';
}

export interface ChangedRecord {
  id: string;
  type: 'thought' | 'action_item';
  data: Record<string, unknown>;
  updatedAt: string;
}

export const MAX_PUSH_CHANGES = 100;

export async function getSyncChanges(
  db: Pool,
  userId: string,
  since: Date,
): Promise<ChangedRecord[]> {
  const [thoughtsResult, actionItemsResult] = await Promise.all([
    db.query<Record<string, unknown>>(
      `SELECT id, raw_text, transcription_source, category, ai_confidence_score,
              status, version, created_at, updated_at
       FROM thoughts
       WHERE user_id = $1 AND updated_at > $2 AND deleted_at IS NULL
       ORDER BY updated_at ASC`,
      [userId, since],
    ),
    db.query<Record<string, unknown>>(
      `SELECT id, thought_id, task, priority, due_date, completed, created_at, updated_at
       FROM action_items
       WHERE user_id = $1 AND updated_at > $2 AND deleted_at IS NULL
       ORDER BY updated_at ASC`,
      [userId, since],
    ),
  ]);

  const thoughts: ChangedRecord[] = thoughtsResult.rows.map((row) => ({
    id: String(row.id),
    type: 'thought',
    data: row,
    updatedAt: String(row.updated_at),
  }));

  const actionItems: ChangedRecord[] = actionItemsResult.rows.map((row) => ({
    id: String(row.id),
    type: 'action_item',
    data: row,
    updatedAt: String(row.updated_at),
  }));

  return [...thoughts, ...actionItems].sort(
    (a, b) => new Date(a.updatedAt).getTime() - new Date(b.updatedAt).getTime(),
  );
}

export async function pushSyncChanges(
  db: Pool,
  userId: string,
  changes: SyncChange[],
): Promise<SyncResult> {
  const result: SyncResult = { applied: [], conflicts: [] };

  for (const change of changes) {
    if (change.type === 'thought') {
      const outcome = await applyThoughtChange(db, userId, change);
      if (outcome.conflict) {
        result.conflicts.push({
          id: change.id,
          type: change.type,
          serverVersion: outcome.serverVersion,
          reason: 'server_newer',
        });
      } else {
        result.applied.push({
          id: change.id,
          type: change.type,
          serverVersion: outcome.serverVersion,
        });
      }
    } else if (change.type === 'action_item') {
      const outcome = await applyActionItemChange(db, userId, change);
      if (outcome.conflict) {
        result.conflicts.push({
          id: change.id,
          type: change.type,
          serverVersion: outcome.serverVersion,
          reason: 'server_newer',
        });
      } else {
        result.applied.push({
          id: change.id,
          type: change.type,
          serverVersion: outcome.serverVersion,
        });
      }
    }
  }

  return result;
}

interface ApplyOutcome {
  conflict: boolean;
  serverVersion: Record<string, unknown>;
}

async function applyThoughtChange(
  db: Pool,
  userId: string,
  change: SyncChange,
): Promise<ApplyOutcome> {
  const existing = await db.query(
    `SELECT id, updated_at FROM thoughts WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL`,
    [change.id, userId],
  );

  if (existing.rows.length === 0) {
    // Record doesn't exist on server — client version wins, return current state
    const current = await db.query(
      `SELECT * FROM thoughts WHERE id = $1`,
      [change.id],
    );
    return { conflict: false, serverVersion: current.rows[0] ?? {} };
  }

  const serverUpdatedAt = new Date(existing.rows[0].updated_at);
  const localTimestamp = new Date(change.localTimestamp);

  if (serverUpdatedAt > localTimestamp) {
    // Server is newer — conflict, return server version
    const serverRow = await db.query(`SELECT * FROM thoughts WHERE id = $1`, [change.id]);
    return { conflict: true, serverVersion: serverRow.rows[0] ?? {} };
  }

  // Local is newer or equal — apply the change
  const data = change.data as Record<string, unknown>;
  const updated = await db.query(
    `UPDATE thoughts
     SET raw_text = COALESCE($3, raw_text),
         category = COALESCE($4, category),
         status = COALESCE($5, status),
         updated_at = NOW()
     WHERE id = $1 AND user_id = $2
     RETURNING *`,
    [change.id, userId, data.raw_text ?? null, data.category ?? null, data.status ?? null],
  );

  return { conflict: false, serverVersion: updated.rows[0] ?? {} };
}

async function applyActionItemChange(
  db: Pool,
  userId: string,
  change: SyncChange,
): Promise<ApplyOutcome> {
  const existing = await db.query(
    `SELECT id, updated_at FROM action_items WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL`,
    [change.id, userId],
  );

  if (existing.rows.length === 0) {
    return { conflict: false, serverVersion: {} };
  }

  const serverUpdatedAt = new Date(existing.rows[0].updated_at);
  const localTimestamp = new Date(change.localTimestamp);

  if (serverUpdatedAt > localTimestamp) {
    const serverRow = await db.query(`SELECT * FROM action_items WHERE id = $1`, [change.id]);
    return { conflict: true, serverVersion: serverRow.rows[0] ?? {} };
  }

  const data = change.data as Record<string, unknown>;
  const updated = await db.query(
    `UPDATE action_items
     SET completed = COALESCE($3, completed),
         due_date = COALESCE($4, due_date),
         updated_at = NOW()
     WHERE id = $1 AND user_id = $2
     RETURNING *`,
    [
      change.id,
      userId,
      data.completed !== undefined ? data.completed : null,
      data.due_date !== undefined ? data.due_date : null,
    ],
  );

  return { conflict: false, serverVersion: updated.rows[0] ?? {} };
}
