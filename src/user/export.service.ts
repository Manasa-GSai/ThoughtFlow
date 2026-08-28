/**
 * ExportService assembles all of a user's data into a ZIP archive containing
 * both JSON and CSV representations of each data type.
 *
 * GDPR Art. 20 (data portability) requires ALL user data to be included —
 * thoughts, action items, custom categories, and audit log entries. The
 * export request itself is logged so there is a compliance trail.
 *
 * Performance target: < 5 seconds for up to 10,000 records (AC-3).
 */
import { Pool } from "pg";
import { buildZip } from "./zip-builder";

// --------------------------------------------------------------------------
// CSV helpers
// --------------------------------------------------------------------------

/**
 * Converts an array of objects to RFC-4180-compliant CSV.
 * Uses the keys of the first record as headers.
 */
export function toCsv(records: Record<string, unknown>[]): string {
  if (records.length === 0) return "";

  const headers = Object.keys(records[0]);

  const escapeCell = (value: unknown): string => {
    const str = value === null || value === undefined ? "" : String(value);
    // Wrap in quotes when the value contains a comma, double-quote, or newline
    if (str.includes(",") || str.includes('"') || str.includes("\n") || str.includes("\r")) {
      return '"' + str.replace(/"/g, '""') + '"';
    }
    return str;
  };

  const rows = [
    headers.map(escapeCell).join(","),
    ...records.map((r) => headers.map((h) => escapeCell(r[h])).join(",")),
  ];

  return rows.join("\n");
}

// --------------------------------------------------------------------------
// Types
// --------------------------------------------------------------------------

export interface ExportResult {
  zipBuffer: Buffer;
  filename: string;
}

export interface ExportServiceDeps {
  db: Pool;
}

export interface ExportService {
  exportUserData(userId: string, ipAddress?: string): Promise<ExportResult>;
}

// --------------------------------------------------------------------------
// Factory
// --------------------------------------------------------------------------

export const createExportService = ({ db }: ExportServiceDeps): ExportService => {
  return {
    async exportUserData(userId: string, ipAddress?: string): Promise<ExportResult> {
      // ----------------------------------------------------------------
      // 1. Fetch all user data in parallel for performance (AC-3)
      // ----------------------------------------------------------------
      const [thoughtsResult, actionItemsResult, categoriesResult, auditResult] =
        await Promise.all([
          db.query(
            `SELECT id, raw_text, transcription_source, category,
                    ai_confidence_score, status, version, created_at, updated_at
             FROM thoughts
             WHERE user_id = $1
             ORDER BY created_at DESC`,
            [userId]
          ),
          db.query(
            `SELECT id, thought_id, task, priority, due_date,
                    completed, completed_at, created_at, updated_at
             FROM action_items
             WHERE user_id = $1
             ORDER BY created_at DESC`,
            [userId]
          ),
          db.query(
            `SELECT id, name, color, sort_order, created_at
             FROM custom_categories
             WHERE user_id = $1
             ORDER BY sort_order, name`,
            [userId]
          ),
          db.query(
            `SELECT id, entity_type, entity_id, action,
                    old_value, new_value, ip_address, timestamp
             FROM audit_log
             WHERE user_id = $1
             ORDER BY timestamp DESC`,
            [userId]
          ),
        ]);

      const thoughts = thoughtsResult.rows;
      const actionItems = actionItemsResult.rows;
      const categories = categoriesResult.rows;
      const auditLog = auditResult.rows;

      // ----------------------------------------------------------------
      // 2. Serialize to JSON strings
      // ----------------------------------------------------------------
      const thoughtsJson = JSON.stringify(thoughts, null, 2);
      const actionItemsJson = JSON.stringify(actionItems, null, 2);
      const categoriesJson = JSON.stringify(categories, null, 2);
      const auditLogJson = JSON.stringify(auditLog, null, 2);

      // ----------------------------------------------------------------
      // 3. Serialize to CSV strings (empty string when no records)
      // ----------------------------------------------------------------
      const thoughtsCsv = toCsv(thoughts);
      const actionItemsCsv = toCsv(actionItems);
      const categoriesCsv = toCsv(categories);
      const auditLogCsv = toCsv(auditLog);

      // ----------------------------------------------------------------
      // 4. Build ZIP archive
      // ----------------------------------------------------------------
      const zipBuffer = buildZip([
        { name: "thoughts.json", content: thoughtsJson },
        { name: "action_items.json", content: actionItemsJson },
        { name: "categories.json", content: categoriesJson },
        { name: "audit_log.json", content: auditLogJson },
        { name: "thoughts.csv", content: thoughtsCsv },
        { name: "action_items.csv", content: actionItemsCsv },
        { name: "categories.csv", content: categoriesCsv },
        { name: "audit_log.csv", content: auditLogCsv },
      ]);

      // ----------------------------------------------------------------
      // 5. Log the export request for compliance audit trail (AC-4)
      // ----------------------------------------------------------------
      await db.query(
        `INSERT INTO audit_log
           (user_id, entity_type, entity_id, action, new_value, ip_address, timestamp)
         VALUES ($1, 'user', $2::uuid, 'data_export', $3, $4, NOW())`,
        [
          userId,
          userId,
          JSON.stringify({
            thoughts_count: thoughts.length,
            action_items_count: actionItems.length,
            categories_count: categories.length,
            audit_entries_count: auditLog.length,
          }),
          ipAddress ?? null,
        ]
      );

      const timestamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
      return {
        zipBuffer,
        filename: `thoughtflow-export-${timestamp}.zip`,
      };
    },
  };
};
