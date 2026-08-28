import { MigrationBuilder, ColumnDefinitions } from "node-pg-migrate";

export const shorthands: ColumnDefinitions | undefined = undefined;

export async function up(pgm: MigrationBuilder): Promise<void> {
  // BR-3: Free tier retention policy requires an 'archived' status so thoughts
  // can be excluded from default queries while remaining exportable for GDPR.
  // PostgreSQL does not support removing enum values, so the down migration
  // is a no-op — accept this as a safe forward-only schema change.
  pgm.addTypeValue("thought_status", "archived");

  // Index to make the daily archive job efficient: narrow to free-tier users
  // with non-archived thoughts that have aged past the 90-day threshold.
  pgm.createIndex("thoughts", ["user_id", "status", "created_at"], {
    name: "idx_thoughts_archive_candidate",
    where: "deleted_at IS NULL",
  });
}

export async function down(_pgm: MigrationBuilder): Promise<void> {
  // PostgreSQL does not support removing values from an existing enum type
  // without recreating it — dropping this index is the only safe rollback.
  _pgm.dropIndex("thoughts", ["user_id", "status", "created_at"], {
    name: "idx_thoughts_archive_candidate",
  });
}
