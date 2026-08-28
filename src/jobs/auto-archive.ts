import { Pool } from "pg";
import { Logger } from "../logger";

/** Number of thoughts updated per DB round-trip. Keeps locks short. */
const DEFAULT_BATCH_SIZE = 500;

/** Free-tier retention window in days (BR-3). */
export const RETENTION_DAYS = 90;

/** UTC hour at which the daily job fires. */
const SCHEDULE_HOUR_UTC = 2;

export interface ArchiveResult {
  archivedCount: number;
  executionTimeMs: number;
}

/**
 * Archives thoughts for Free-tier users whose `created_at` exceeds the 90-day
 * retention window. Uses batched UPDATEs to avoid holding a table-level lock
 * for the full run — satisfying the constraint that the job must not lock the
 * database for extended periods.
 *
 * Idempotent: the WHERE clause excludes already-archived rows, so running
 * twice produces the same result.
 */
export async function archiveFreeTierThoughts(
  db: Pool,
  batchSize: number = DEFAULT_BATCH_SIZE
): Promise<ArchiveResult> {
  const start = Date.now();
  let totalArchived = 0;

  let batchArchived: number;
  do {
    const result = await db.query(
      `UPDATE thoughts
       SET status = 'archived', updated_at = NOW()
       WHERE id IN (
         SELECT t.id
         FROM thoughts t
         JOIN users u ON u.id = t.user_id
         WHERE u.tier = 'free'
           AND t.created_at < NOW() - INTERVAL '${RETENTION_DAYS} days'
           AND t.status != 'archived'
           AND t.deleted_at IS NULL
         LIMIT $1
       )`,
      [batchSize]
    );
    batchArchived = result.rowCount ?? 0;
    totalArchived += batchArchived;
  } while (batchArchived === batchSize);

  return { archivedCount: totalArchived, executionTimeMs: Date.now() - start };
}

/**
 * Restores all archived thoughts for a user to 'transcribed' status.
 * Called when a Free-tier user upgrades to Pro or Enterprise so their
 * previously archived thoughts become visible again without data loss.
 */
export async function unarchiveThoughtsForUser(
  db: Pool,
  userId: string
): Promise<number> {
  const result = await db.query(
    `UPDATE thoughts
     SET status = 'transcribed', updated_at = NOW()
     WHERE user_id = $1
       AND status = 'archived'
       AND deleted_at IS NULL`,
    [userId]
  );
  return result.rowCount ?? 0;
}

/**
 * Returns the next Date at which the archive job should fire (2:00 AM UTC).
 * Exported for testability so unit tests can verify scheduling math without
 * spinning up real timers.
 */
export function getNextRunAt(now: Date = new Date()): Date {
  const next = new Date(now);
  next.setUTCHours(SCHEDULE_HOUR_UTC, 0, 0, 0);
  // If 2 AM today is already past, target 2 AM tomorrow.
  if (next.getTime() <= now.getTime()) {
    next.setUTCDate(next.getUTCDate() + 1);
  }
  return next;
}

/**
 * Starts the daily auto-archive scheduler.  Calculates the milliseconds until
 * the next 2 AM UTC and uses a recursive setTimeout chain so drift does not
 * compound over time (unlike setInterval).
 *
 * Returns the initial timeout handle so callers can cancel it during testing
 * or graceful shutdown.
 */
export function startAutoArchiveJob(db: Pool, logger: Logger): NodeJS.Timeout {
  function scheduleNext(): NodeJS.Timeout {
    const nextRun = getNextRunAt();
    const delayMs = nextRun.getTime() - Date.now();

    logger.info("auto_archive_scheduled", {
      next_run_utc: nextRun.toISOString(),
      delay_ms: delayMs,
    });

    return setTimeout(async () => {
      logger.info("auto_archive_started");
      try {
        const result = await archiveFreeTierThoughts(db);
        logger.info("auto_archive_completed", {
          archived_count: result.archivedCount,
          execution_time_ms: result.executionTimeMs,
        });
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        logger.error("auto_archive_failed", { error_message: message });
      }
      // Schedule the next run immediately after this one completes.
      scheduleNext();
    }, delayMs);
  }

  return scheduleNext();
}
