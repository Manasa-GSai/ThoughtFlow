/**
 * process-deletions job (WO-036)
 *
 * Runs on a daily schedule (e.g. cron "0 2 * * *" — 2 AM UTC) and performs
 * the irreversible hard delete for accounts that have completed their 30-day
 * grace period.
 *
 * Compliance constraints:
 * - Hard deletion must be irreversible — no soft delete for GDPR (constraint).
 * - Audit log rows for the deletion request itself are retained for 2 years.
 *   The audit_log table has INSERT-only rules (no UPDATE/DELETE), so those
 *   rows survive the CASCADE DELETE. The user_id FK is SET NULL on delete,
 *   meaning the compliance record persists without linking to the user.
 *
 * Usage:
 *   Run directly:  ts-node src/jobs/process-deletions.ts
 *   As a scheduled lambda / Cloud Run job: import processExpiredDeletions and
 *   call it from your scheduler handler.
 */
import { Pool } from "pg";

export interface ProcessDeletionsResult {
  processedCount: number;
  errors: Array<{ userId: string; error: string }>;
}

/**
 * Finds all users whose deletion_scheduled_at has passed and hard-deletes
 * their data. Related tables (thoughts, action_items, custom_categories) are
 * CASCADE-deleted by the FK constraint. The audit_log user_id FK is SET NULL,
 * preserving the compliance record.
 *
 * Each user is processed in its own transaction so a single failure does not
 * roll back the entire batch.
 */
export async function processExpiredDeletions(
  db: Pool,
  now: Date = new Date()
): Promise<ProcessDeletionsResult> {
  // Find all accounts past their grace period
  const pendingResult = await db.query<{ id: string; email: string }>(
    `SELECT id, email
     FROM users
     WHERE deletion_scheduled_at <= $1
       AND deleted_at IS NULL`,
    [now]
  );

  const users = pendingResult.rows;
  const errors: Array<{ userId: string; error: string }> = [];
  let processedCount = 0;

  for (const user of users) {
    const client = await db.connect();
    try {
      await client.query("BEGIN");

      // Log the hard-delete event before we lose the user record.
      // The audit_log INSERT-only rule ensures this row outlives the user.
      // user_id is SET NULL by the FK on delete, so we record the original
      // id in new_value for the compliance trail.
      await client.query(
        `INSERT INTO audit_log
           (user_id, entity_type, entity_id, action, new_value, timestamp)
         VALUES ($1, 'user', $2::uuid, 'hard_deleted', $3, NOW())`,
        [
          user.id,
          user.id,
          JSON.stringify({ user_id: user.id, hard_deleted_at: now.toISOString() }),
        ]
      );

      // Hard delete the user record. CASCADE handles thoughts, action_items,
      // and custom_categories. The audit_log rows become orphaned (user_id → NULL)
      // but are preserved for the 2-year retention requirement.
      await client.query(`DELETE FROM users WHERE id = $1`, [user.id]);

      await client.query("COMMIT");
      processedCount++;
    } catch (err: unknown) {
      await client.query("ROLLBACK");
      const message = err instanceof Error ? err.message : String(err);
      errors.push({ userId: user.id, error: message });
    } finally {
      client.release();
    }
  }

  return { processedCount, errors };
}

// --------------------------------------------------------------------------
// Standalone entry point (runs when executed directly via ts-node)
// --------------------------------------------------------------------------
if (require.main === module) {
  const connectionString =
    process.env.DATABASE_URL ??
    "postgresql://localhost:5432/thoughtflow";

  const pool = new Pool({ connectionString });

  processExpiredDeletions(pool)
    .then(({ processedCount, errors }) => {
      console.log(`process-deletions: deleted ${processedCount} accounts`);
      if (errors.length > 0) {
        console.error("process-deletions: errors", errors);
        process.exit(1);
      }
    })
    .catch((err) => {
      console.error("process-deletions: fatal error", err);
      process.exit(1);
    })
    .finally(() => pool.end());
}
