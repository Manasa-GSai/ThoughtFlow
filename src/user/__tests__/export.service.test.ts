import { toCsv, createExportService } from "../export.service";
import { buildZip } from "../zip-builder";

// ---------------------------------------------------------------------------
// toCsv unit tests
// ---------------------------------------------------------------------------
describe("toCsv", () => {
  it("returns empty string for empty array", () => {
    expect(toCsv([])).toBe("");
  });

  it("produces header row + data rows", () => {
    const csv = toCsv([
      { id: "1", name: "Alice", score: 42 },
      { id: "2", name: "Bob", score: 0 },
    ]);
    const lines = csv.split("\n");
    expect(lines[0]).toBe("id,name,score");
    expect(lines[1]).toBe("1,Alice,42");
    expect(lines[2]).toBe("2,Bob,0");
  });

  it("wraps values containing commas in double quotes", () => {
    const csv = toCsv([{ text: "hello, world" }]);
    expect(csv).toContain('"hello, world"');
  });

  it("escapes double quotes inside quoted fields", () => {
    const csv = toCsv([{ text: 'say "hello"' }]);
    expect(csv).toContain('"say ""hello"""');
  });

  it("wraps values containing newlines in double quotes", () => {
    const csv = toCsv([{ text: "line1\nline2" }]);
    expect(csv).toContain('"line1\nline2"');
  });

  it("represents null/undefined as empty string", () => {
    const csv = toCsv([{ a: null, b: undefined }]);
    const lines = csv.split("\n");
    expect(lines[1]).toBe(",");
  });

  it("handles single-row export", () => {
    const csv = toCsv([{ id: "abc" }]);
    const lines = csv.split("\n");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toBe("id");
    expect(lines[1]).toBe("abc");
  });
});

// ---------------------------------------------------------------------------
// buildZip unit tests
// ---------------------------------------------------------------------------
describe("buildZip", () => {
  it("returns a Buffer starting with the local file header signature", () => {
    const buf = buildZip([{ name: "test.txt", content: "hello" }]);
    expect(buf).toBeInstanceOf(Buffer);
    // PK signature: 0x04034b50 in little-endian
    expect(buf.readUInt32LE(0)).toBe(0x04034b50);
  });

  it("ends with the End-of-Central-Directory signature", () => {
    const buf = buildZip([{ name: "test.txt", content: "hello" }]);
    const eocdSignature = buf.readUInt32LE(buf.length - 22);
    expect(eocdSignature).toBe(0x06054b50);
  });

  it("EOCD reports the correct number of entries", () => {
    const files = [
      { name: "a.txt", content: "aaa" },
      { name: "b.txt", content: "bbb" },
    ];
    const buf = buildZip(files);
    // entries count is at EOCD offset +8 (2 bytes)
    const entryCount = buf.readUInt16LE(buf.length - 22 + 8);
    expect(entryCount).toBe(2);
  });

  it("produces a non-empty archive for empty file list", () => {
    const buf = buildZip([]);
    expect(buf.length).toBeGreaterThan(0);
    // EOCD signature is always present
    const eocdSignature = buf.readUInt32LE(buf.length - 22);
    expect(eocdSignature).toBe(0x06054b50);
  });

  it("handles files with unicode filenames", () => {
    const buf = buildZip([{ name: "données.json", content: "{}" }]);
    expect(buf).toBeInstanceOf(Buffer);
    expect(buf.readUInt32LE(0)).toBe(0x04034b50);
  });
});

// ---------------------------------------------------------------------------
// ExportService unit tests
// ---------------------------------------------------------------------------
describe("createExportService", () => {
  const makeMockDb = (rows: {
    thoughts?: object[];
    actionItems?: object[];
    categories?: object[];
    auditLog?: object[];
  }) => {
    let callCount = 0;
    const queryOrder = [
      { rows: rows.thoughts ?? [] },
      { rows: rows.actionItems ?? [] },
      { rows: rows.categories ?? [] },
      { rows: rows.auditLog ?? [] },
    ];

    return {
      // Promise.all fires 4 queries simultaneously; we track by call count
      query: jest.fn().mockImplementation(() => {
        // First 4 calls return data; 5th call is the audit INSERT
        if (callCount < 4) {
          return Promise.resolve(queryOrder[callCount++]);
        }
        callCount++;
        return Promise.resolve({ rows: [] });
      }),
    };
  };

  it("returns a zip buffer with a filename", async () => {
    const db = makeMockDb({}) as any;
    const service = createExportService({ db });
    const result = await service.exportUserData("user-1");

    expect(result.zipBuffer).toBeInstanceOf(Buffer);
    expect(result.filename).toMatch(/thoughtflow-export-.*\.zip/);
  });

  it("includes all 8 files in the ZIP (4 JSON + 4 CSV)", async () => {
    const db = makeMockDb({
      thoughts: [{ id: "t1", raw_text: "hi" }],
      actionItems: [{ id: "a1", task: "do it" }],
    }) as any;
    const service = createExportService({ db });
    const { zipBuffer } = await service.exportUserData("user-1");

    // EOCD entry count
    const entryCount = zipBuffer.readUInt16LE(zipBuffer.length - 22 + 8);
    expect(entryCount).toBe(8);
  });

  it("logs a data_export audit entry", async () => {
    const db = makeMockDb({}) as any;
    const service = createExportService({ db });
    await service.exportUserData("user-1", "127.0.0.1");

    const auditCall = db.query.mock.calls.find(
      (args: any[]) =>
        typeof args[0] === "string" && args[0].includes("data_export")
    );
    expect(auditCall).toBeDefined();
    expect(auditCall[1][3]).toBe("127.0.0.1");
  });

  it("queries ALL user data tables", async () => {
    const db = makeMockDb({}) as any;
    const service = createExportService({ db });
    await service.exportUserData("user-1");

    const sqls: string[] = db.query.mock.calls.map((args: any[]) => args[0] as string);
    expect(sqls.some((sql) => sql.includes("FROM thoughts"))).toBe(true);
    expect(sqls.some((sql) => sql.includes("FROM action_items"))).toBe(true);
    expect(sqls.some((sql) => sql.includes("FROM custom_categories"))).toBe(true);
    expect(sqls.some((sql) => sql.includes("FROM audit_log"))).toBe(true);
  });

  it("passes userId as a query parameter (user isolation)", async () => {
    const db = makeMockDb({}) as any;
    const service = createExportService({ db });
    await service.exportUserData("user-42");

    const allParams: unknown[] = db.query.mock.calls.flatMap((args: any[]) =>
      Array.isArray(args[1]) ? args[1] : []
    );
    expect(allParams).toContain("user-42");
  });
});
