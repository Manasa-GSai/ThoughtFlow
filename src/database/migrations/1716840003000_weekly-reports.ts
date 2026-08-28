import { MigrationBuilder, ColumnDefinitions } from "node-pg-migrate";

export const shorthands: ColumnDefinitions | undefined = undefined;

export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.createTable("weekly_reports", {
    id: {
      type: "uuid",
      primaryKey: true,
      default: pgm.func("uuid_generate_v4()"),
    },
    user_id: {
      type: "uuid",
      notNull: true,
      references: "users",
      onDelete: "CASCADE",
    },
    week_start: {
      type: "date",
      notNull: true,
    },
    week_end: {
      type: "date",
      notNull: true,
    },
    // Aggregated statistics stored as JSONB for flexibility:
    // { totalThoughts, categoryDistribution, actionItemsCreated, actionItemsCompleted, completionRate, mostProductiveDay }
    data: {
      type: "jsonb",
      notNull: true,
    },
    ai_insight: {
      type: "text",
    },
    created_at: {
      type: "timestamptz",
      notNull: true,
      default: pgm.func("now()"),
    },
  });

  // Unique constraint ensures one report per user per week
  pgm.addConstraint("weekly_reports", "unique_user_week", {
    unique: ["user_id", "week_start"],
  });

  pgm.createIndex("weekly_reports", ["user_id", "week_start"], {
    name: "idx_weekly_reports_user_week",
  });
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.dropTable("weekly_reports");
}
