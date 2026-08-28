import { up, down } from "../migrations/1716840003000_thought-versions";

const mockPgm = () => {
  const calls: Array<{ method: string; args: unknown[] }> = [];

  const recorder = (method: string) =>
    (...args: unknown[]) => {
      calls.push({ method, args });
    };

  return {
    pgm: {
      sql: recorder("sql"),
      createTable: recorder("createTable"),
      createIndex: recorder("createIndex"),
      addConstraint: recorder("addConstraint"),
      dropTable: recorder("dropTable"),
      func: (val: string) => ({ toString: () => val }),
    } as any,
    calls,
  };
};

describe("thought_versions migration", () => {
  describe("up()", () => {
    it("creates the thought_versions table", async () => {
      const { pgm, calls } = mockPgm();
      await up(pgm);

      const tables = calls
        .filter((c) => c.method === "createTable")
        .map((c) => c.args[0]);
      expect(tables).toContain("thought_versions");
    });

    it("adds unique constraint on (thought_id, version_number)", async () => {
      const { pgm, calls } = mockPgm();
      await up(pgm);

      const constraints = calls.filter((c) => c.method === "addConstraint");
      expect(constraints).toHaveLength(1);
      expect(constraints[0].args[0]).toBe("thought_versions");
      expect(constraints[0].args[1]).toBe("uq_thought_version");
    });

    it("creates performance indexes on thought_versions", async () => {
      const { pgm, calls } = mockPgm();
      await up(pgm);

      const indexes = calls.filter((c) => c.method === "createIndex");
      const indexTargets = indexes.map((c) => c.args[0]);
      expect(indexTargets.filter((t) => t === "thought_versions").length).toBeGreaterThanOrEqual(1);
    });

    it("adds immutability rules to prevent update and delete of version records", async () => {
      const { pgm, calls } = mockPgm();
      await up(pgm);

      const sqlStatements = calls
        .filter((c) => c.method === "sql")
        .map((c) => c.args[0] as string);

      expect(sqlStatements.some((s) => s.includes("thought_versions_no_update"))).toBe(true);
      expect(sqlStatements.some((s) => s.includes("thought_versions_no_delete"))).toBe(true);
    });

    it("can be called without throwing", async () => {
      const { pgm } = mockPgm();
      await expect(up(pgm)).resolves.not.toThrow();
    });
  });

  describe("down()", () => {
    it("drops the thought_versions table", async () => {
      const { pgm, calls } = mockPgm();
      await down(pgm);

      const drops = calls.filter((c) => c.method === "dropTable").map((c) => c.args[0]);
      expect(drops).toContain("thought_versions");
    });

    it("removes immutability rules before dropping the table", async () => {
      const { pgm, calls } = mockPgm();
      await down(pgm);

      const sqlIdx = (pattern: string) =>
        calls
          .filter((c) => c.method === "sql")
          .findIndex((c) => (c.args[0] as string).includes(pattern));

      const dropTableIdx = calls.findIndex(
        (c) => c.method === "dropTable" && c.args[0] === "thought_versions"
      );

      // Rules must be dropped before the table is dropped
      expect(sqlIdx("thought_versions_no_update")).toBeLessThan(dropTableIdx);
      expect(sqlIdx("thought_versions_no_delete")).toBeLessThan(dropTableIdx);
    });

    it("can be called without throwing", async () => {
      const { pgm } = mockPgm();
      await expect(down(pgm)).resolves.not.toThrow();
    });
  });
});
