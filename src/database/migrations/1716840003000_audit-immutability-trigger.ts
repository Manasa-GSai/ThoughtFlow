import { MigrationBuilder, ColumnDefinitions } from "node-pg-migrate";

export const shorthands: ColumnDefinitions | undefined = undefined;

/**
 * WO-044: Audit Logging for SOC 2 Compliance
 *
 * This migration:
 *   1. Adds user_agent and correlation_id columns to audit_log (AC #2)
 *   2. Makes entity_id nullable so auth events (login/logout) can be recorded
 *      without a resource-level entity identifier
 *   3. Creates audit_log_archive table for 2-year retention policy (AC #4)
 *   4. Replaces the silent RULES with a hard-reject trigger so UPDATE/DELETE
 *      attempts raise a visible exception (AC #3)
 *   5. Creates an archive maintenance function that temporarily lifts the
 *      immutability guard so rows can be moved to cold storage
 *   6. Adds indexes on action and timestamp to support the admin query endpoint
 */
export async function up(pgm: MigrationBuilder): Promise<void> {
  // 1. Extend audit_log with fields required by AC #2
  pgm.addColumns("audit_log", {
    user_agent: { type: "text" },
    correlation_id: { type: "varchar(64)" },
  });

  // 2. Make entity_id nullable — auth events have no resource-level entity
  pgm.alterColumn("audit_log", "entity_id", { notNull: false });

  // 3. Drop the silent DO INSTEAD NOTHING rules — they hide errors rather than
  //    surfacing them, making it hard to detect misconfigured write paths.
  pgm.sql("DROP RULE IF EXISTS audit_log_no_update ON audit_log");
  pgm.sql("DROP RULE IF EXISTS audit_log_no_delete ON audit_log");

  // 4. Trigger function must be created BEFORE any trigger that references it.
  //    Raises exception for all UPDATE/DELETE unless the session variable
  //    app.audit_archive_mode = 'true' is set by the archive maintenance procedure.
  pgm.sql(`
    CREATE OR REPLACE FUNCTION audit_log_immutable()
    RETURNS TRIGGER AS $$
    BEGIN
      -- Archive maintenance procedure signals its intent via a session variable
      -- so it can move rows to cold storage without violating the immutability contract
      IF current_setting('app.audit_archive_mode', true) = 'true' THEN
        RETURN OLD;
      END IF;
      RAISE EXCEPTION 'Audit log is immutable — INSERT only';
    END;
    $$ LANGUAGE plpgsql
  `);

  pgm.sql(`
    CREATE TRIGGER audit_log_immutable
      BEFORE UPDATE OR DELETE ON audit_log
      FOR EACH ROW EXECUTE FUNCTION audit_log_immutable()
  `);

  // 5. Archive table mirrors audit_log structure.
  //    Created after the trigger function so we can attach the same immutability
  //    guard to it immediately.
  pgm.sql(`
    CREATE TABLE IF NOT EXISTS audit_log_archive (
      LIKE audit_log INCLUDING DEFAULTS INCLUDING CONSTRAINTS
    )
  `);
  // Mirror immutability on the archive table — archived data must also be protected
  pgm.sql(`
    CREATE TRIGGER audit_log_archive_immutable
      BEFORE UPDATE OR DELETE ON audit_log_archive
      FOR EACH ROW EXECUTE FUNCTION audit_log_immutable()
  `);

  // 5. Stored procedure for the monthly archive job (called from src/jobs/archive-audit-logs.ts).
  //    It sets the session variable so the trigger allows the DELETE, then clears it.
  //    Running TRUNCATE instead of DELETE is intentionally avoided — TRUNCATE bypasses
  //    row-level triggers entirely and would silently skip the archive INSERT.
  pgm.sql(`
    CREATE OR REPLACE FUNCTION archive_old_audit_logs(
      cutoff_interval INTERVAL DEFAULT '2 years'
    )
    RETURNS INTEGER AS $$
    DECLARE
      archived_count INTEGER;
    BEGIN
      PERFORM set_config('app.audit_archive_mode', 'true', true);

      WITH deleted AS (
        DELETE FROM audit_log
        WHERE timestamp < NOW() - cutoff_interval
        RETURNING *
      ), inserted AS (
        INSERT INTO audit_log_archive SELECT * FROM deleted
        RETURNING 1
      )
      SELECT COUNT(*) INTO archived_count FROM inserted;

      PERFORM set_config('app.audit_archive_mode', 'false', true);
      RETURN archived_count;
    END;
    $$ LANGUAGE plpgsql
  `);

  // 6. Indexes supporting the admin audit-log query endpoint (AC #5)
  pgm.createIndex("audit_log", "action", { name: "idx_audit_log_action" });
  pgm.createIndex("audit_log", "timestamp", { name: "idx_audit_log_timestamp" });
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.dropIndex("audit_log", "timestamp", { name: "idx_audit_log_timestamp" });
  pgm.dropIndex("audit_log", "action", { name: "idx_audit_log_action" });

  pgm.sql("DROP FUNCTION IF EXISTS archive_old_audit_logs(INTERVAL)");
  pgm.sql("DROP TRIGGER IF EXISTS audit_log_immutable ON audit_log");
  pgm.sql("DROP TRIGGER IF EXISTS audit_log_archive_immutable ON audit_log_archive");
  pgm.sql("DROP FUNCTION IF EXISTS audit_log_immutable()");
  pgm.sql("DROP TABLE IF EXISTS audit_log_archive");

  // Restore the original silent rules
  pgm.sql(`
    CREATE RULE audit_log_no_update AS ON UPDATE TO audit_log
    DO INSTEAD NOTHING
  `);
  pgm.sql(`
    CREATE RULE audit_log_no_delete AS ON DELETE TO audit_log
    DO INSTEAD NOTHING
  `);

  pgm.alterColumn("audit_log", "entity_id", { notNull: true });
  pgm.dropColumns("audit_log", ["correlation_id", "user_agent"]);
}
