import { MigrationBuilder, ColumnDefinitions } from "node-pg-migrate";

export const shorthands: ColumnDefinitions | undefined = undefined;

/**
 * Adds GDPR deletion lifecycle columns to the users table (WO-036).
 *
 * - is_active: false during the 30-day grace period — auth middleware
 *   rejects login for inactive accounts so data is preserved but inaccessible.
 * - deletion_requested_at: timestamp of the initial DELETE /api/user/data call.
 * - deletion_scheduled_at: deletion_requested_at + 30 days, checked by the
 *   nightly process-deletions job to trigger the irreversible hard delete.
 */
export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.addColumns("users", {
    is_active: {
      type: "boolean",
      notNull: true,
      default: true,
    },
    deletion_requested_at: { type: "timestamptz" },
    deletion_scheduled_at: { type: "timestamptz" },
  });

  // Index to make the nightly job scan fast — only rows with a scheduled date
  pgm.createIndex("users", "deletion_scheduled_at", {
    where: "deletion_scheduled_at IS NOT NULL",
    name: "idx_users_pending_deletion",
  });
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.dropIndex("users", [], { name: "idx_users_pending_deletion" });
  pgm.dropColumns("users", [
    "is_active",
    "deletion_requested_at",
    "deletion_scheduled_at",
  ]);
}
