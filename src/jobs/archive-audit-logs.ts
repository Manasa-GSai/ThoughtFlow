import { Pool } from 'pg';
import { Logger } from '../logger/logger';

/**
 * WO-044: Monthly Audit Log Archive Job — 2-Year Retention Policy
 *
 * SOC 2 Type II requires audit logs to be retained for a minimum of 2 years.
 * This job moves entries older than the retention window from the active
 * audit_log table to audit_log_archive (cold storage), preserving the full
 * audit trail while keeping the hot table lean.
 *
 * Immutability design note:
 *   The audit_log table has a BEFORE UPDATE/DELETE trigger that rejects direct
 *   modifications.  The archive_old_audit_logs() stored procedure (created in
 *   migration 1716840003000) temporarily sets the session variable
 *   app.audit_archive_mode = 'true', which the trigger checks before raising
 *   its exception.  This ensures the archived rows are genuinely moved (copied
 *   to archive + deleted from hot table) rather than just copied.
 *
 * Intended call site: a cron scheduler (e.g. node-cron or a managed job
 * service) that invokes this function once per month.
 */

export interface ArchiveResult {
  /** Number of rows moved to audit_log_archive */
  archivedCount: number;
  /** Wall-clock time for the operation in milliseconds */
  durationMs: number;
}

/**
 * Move audit_log entries older than `retentionDays` (default: 730 = 2 years)
 * into audit_log_archive by calling the stored procedure.
 *
 * The function is idempotent — running it multiple times will simply find no
 * additional rows to archive if the previous run completed successfully.
 *
 * @param db              - pg Pool connected to the application database
 * @param logger          - application logger for progress / error reporting
 * @param retentionDays   - minimum age (in days) for a row to be archived
 *                          (default 730 = 2 years, the SOC 2 minimum)
 */
export async function archiveOldAuditLogs(
  db: Pool,
  logger: Logger,
  retentionDays = 730,
): Promise<ArchiveResult> {
  const start = Date.now();

  logger.info('audit_log_archive_started', { retention_days: retentionDays });

  const result = await db.query<{ archive_old_audit_logs: number }>(
    'SELECT archive_old_audit_logs($1::interval)',
    [`${retentionDays} days`],
  );

  const archivedCount =
    Number(result.rows[0]?.archive_old_audit_logs ?? 0);
  const durationMs = Date.now() - start;

  logger.info('audit_log_archive_completed', {
    archived_count: archivedCount,
    duration_ms: durationMs,
    retention_days: retentionDays,
  });

  return { archivedCount, durationMs };
}
