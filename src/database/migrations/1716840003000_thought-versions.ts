import { MigrationBuilder, ColumnDefinitions } from "node-pg-migrate";

export const shorthands: ColumnDefinitions | undefined = undefined;

export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.createTable("thought_versions", {
    id: {
      type: "uuid",
      primaryKey: true,
      default: pgm.func("uuid_generate_v4()"),
    },
    thought_id: {
      type: "uuid",
      notNull: true,
      references: "thoughts",
      onDelete: "CASCADE",
    },
    version_number: {
      type: "integer",
      notNull: true,
    },
    raw_text: { type: "text" },
    category: { type: "varchar(100)" },
    updated_by: {
      type: "uuid",
      // Nullable so GDPR hard-delete can clear the reference without losing version history
      references: "users",
      onDelete: "SET NULL",
    },
    created_at: {
      type: "timestamptz",
      notNull: true,
      default: pgm.func("now()"),
    },
  });

  // Enforce uniqueness: each thought can have at most one record per version number
  pgm.addConstraint(
    "thought_versions",
    "uq_thought_version",
    "UNIQUE (thought_id, version_number)"
  );

  pgm.createIndex("thought_versions", ["thought_id", "version_number"]);
  pgm.createIndex("thought_versions", "thought_id");

  // Prevent modification of historical version records — history is immutable
  pgm.sql(`
    CREATE RULE thought_versions_no_update AS ON UPDATE TO thought_versions
    DO INSTEAD NOTHING;
  `);
  pgm.sql(`
    CREATE RULE thought_versions_no_delete AS ON DELETE TO thought_versions
    DO INSTEAD NOTHING;
  `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.sql("DROP RULE IF EXISTS thought_versions_no_delete ON thought_versions");
  pgm.sql("DROP RULE IF EXISTS thought_versions_no_update ON thought_versions");

  pgm.dropTable("thought_versions");
}
