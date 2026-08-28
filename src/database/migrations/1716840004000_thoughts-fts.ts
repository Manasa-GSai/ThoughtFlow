import { MigrationBuilder, ColumnDefinitions } from "node-pg-migrate";

export const shorthands: ColumnDefinitions | undefined = undefined;

export async function up(pgm: MigrationBuilder): Promise<void> {
  // 1. Add tsvector column
  pgm.addColumn("thoughts", {
    search_vector: { type: "tsvector" },
  });

  // 2. GIN index for fast full-text search
  pgm.createIndex("thoughts", ["search_vector"], {
    name: "idx_thoughts_fts",
    method: "gin",
  });

  // 3. Populate existing rows
  pgm.sql(`
    UPDATE thoughts
    SET search_vector = to_tsvector('english', coalesce(raw_text, ''))
    WHERE search_vector IS NULL;
  `);

  // 4. Trigger function to keep search_vector in sync on INSERT/UPDATE
  pgm.sql(`
    CREATE OR REPLACE FUNCTION thoughts_search_vector_update()
    RETURNS trigger AS $$
    BEGIN
      NEW.search_vector := to_tsvector('english', coalesce(NEW.raw_text, ''));
      RETURN NEW;
    END;
    $$ LANGUAGE plpgsql;
  `);

  pgm.sql(`
    CREATE TRIGGER thoughts_search_vector_trigger
    BEFORE INSERT OR UPDATE OF raw_text
    ON thoughts
    FOR EACH ROW EXECUTE FUNCTION thoughts_search_vector_update();
  `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.sql(`DROP TRIGGER IF EXISTS thoughts_search_vector_trigger ON thoughts;`);
  pgm.sql(`DROP FUNCTION IF EXISTS thoughts_search_vector_update;`);
  pgm.dropIndex("thoughts", [], { name: "idx_thoughts_fts" });
  pgm.dropColumn("thoughts", "search_vector");
}
