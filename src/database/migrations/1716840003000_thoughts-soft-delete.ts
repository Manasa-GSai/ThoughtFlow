import { MigrationBuilder, ColumnDefinitions } from "node-pg-migrate";

export const shorthands: ColumnDefinitions | undefined = undefined;

export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.addColumn("thoughts", {
    deleted_at: { type: "timestamptz", notNull: false },
  });

  pgm.addIndex("thoughts", ["user_id", "deleted_at"], {
    name: "idx_thoughts_active_user",
    where: "deleted_at IS NULL",
  });
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.dropIndex("thoughts", [], { name: "idx_thoughts_active_user" });
  pgm.dropColumn("thoughts", "deleted_at");
}
