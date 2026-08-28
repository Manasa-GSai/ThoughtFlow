import express from "express";
import request from "supertest";
import { createThoughtsRouter } from "../thoughts.router";

// --- Mock helpers ---

/**
 * Creates a mock pg Pool that simulates transactional PoolClients.
 * `clientQuery` is the jest.fn() used for all queries on the PoolClient
 * (transactions). `poolQuery` is for direct pool.query() calls.
 */
const createMockDb = () => {
  const poolQuery = jest.fn();
  const clientQuery = jest.fn();
  const clientRelease = jest.fn();

  const mockClient = {
    query: clientQuery,
    release: clientRelease,
  };

  const mockPool = {
    query: poolQuery,
    connect: jest.fn().mockResolvedValue(mockClient),
  } as any;

  return { mockPool, poolQuery, clientQuery, clientRelease };
};

const createApp = (pool: any, userOverride?: any) => {
  const app = express();
  app.use(express.json());
  app.use((req: any, _res, next) => {
    req.user = userOverride || { id: "user-1", tier: "pro" };
    next();
  });
  app.use("/api/thoughts", createThoughtsRouter(pool));
  return app;
};

// ---------------------------------------------------------------------------
// Unit tests — version creation on PUT
// ---------------------------------------------------------------------------
describe("PUT /api/thoughts/:id — version creation", () => {
  it("creates a version record with the previous state before updating", async () => {
    const { mockPool, clientQuery, clientRelease } = createMockDb();

    clientQuery
      .mockResolvedValueOnce({ rows: [] }) // BEGIN
      .mockResolvedValueOnce({
        rows: [{ id: "t1", raw_text: "original text", category: "work" }],
      }) // SELECT current state
      .mockResolvedValueOnce({ rows: [] }) // INSERT thought_versions
      .mockResolvedValueOnce({
        rows: [{ id: "t1", raw_text: "updated text", category: "work", status: "categorized", version: 2, updated_at: new Date() }],
      }) // UPDATE thoughts
      .mockResolvedValueOnce({ rows: [] }) // INSERT audit_log
      .mockResolvedValueOnce({ rows: [] }); // COMMIT

    const app = createApp(mockPool);
    const res = await request(app)
      .put("/api/thoughts/t1")
      .send({ raw_text: "updated text" })
      .expect(200);

    expect(res.body.raw_text).toBe("updated text");

    // Verify a version INSERT was issued
    const versionInsert = clientQuery.mock.calls.find(
      (call) =>
        typeof call[0] === "string" && call[0].includes("thought_versions")
    );
    expect(versionInsert).toBeDefined();

    // Version INSERT should use the previous raw_text
    expect(versionInsert![1]).toContain("original text");

    // Client must be released
    expect(clientRelease).toHaveBeenCalled();
  });

  it("rolls back and returns 404 when thought does not exist", async () => {
    const { mockPool, clientQuery, clientRelease } = createMockDb();

    clientQuery
      .mockResolvedValueOnce({ rows: [] }) // BEGIN
      .mockResolvedValueOnce({ rows: [] }) // SELECT → not found
      .mockResolvedValueOnce({ rows: [] }); // ROLLBACK

    const app = createApp(mockPool);
    await request(app)
      .put("/api/thoughts/missing")
      .send({ raw_text: "anything" })
      .expect(404);

    const rollback = clientQuery.mock.calls.find(
      (call) => call[0] === "ROLLBACK"
    );
    expect(rollback).toBeDefined();
    expect(clientRelease).toHaveBeenCalled();
  });

  it("increments version_number relative to the last existing version", async () => {
    const { mockPool, clientQuery } = createMockDb();

    clientQuery
      .mockResolvedValueOnce({ rows: [] }) // BEGIN
      .mockResolvedValueOnce({
        rows: [{ id: "t1", raw_text: "v2 text", category: "ideas" }],
      }) // SELECT current
      .mockResolvedValueOnce({ rows: [] }) // INSERT thought_versions
      .mockResolvedValueOnce({
        rows: [{ id: "t1", raw_text: "v3 text", category: "ideas", status: "categorized", version: 3, updated_at: new Date() }],
      }) // UPDATE
      .mockResolvedValueOnce({ rows: [] }) // audit_log
      .mockResolvedValueOnce({ rows: [] }); // COMMIT

    const app = createApp(mockPool);
    await request(app)
      .put("/api/thoughts/t1")
      .send({ raw_text: "v3 text" })
      .expect(200);

    // The INSERT into thought_versions uses COALESCE(MAX+1, 1) in SQL
    const versionInsertCall = clientQuery.mock.calls.find(
      (call) =>
        typeof call[0] === "string" && call[0].includes("thought_versions")
    );
    expect(versionInsertCall![0]).toContain("COALESCE");
    expect(versionInsertCall![0]).toContain("MAX(version_number)");
  });

  it("wraps version creation and thought update in the same transaction", async () => {
    const { mockPool, clientQuery } = createMockDb();

    clientQuery
      .mockResolvedValueOnce({ rows: [] }) // BEGIN
      .mockResolvedValueOnce({ rows: [{ id: "t1", raw_text: "old", category: "work" }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id: "t1", raw_text: "new", category: "work", status: "categorized", version: 2, updated_at: new Date() }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] }); // COMMIT

    const app = createApp(mockPool);
    await request(app)
      .put("/api/thoughts/t1")
      .send({ raw_text: "new" })
      .expect(200);

    const queryTexts = clientQuery.mock.calls.map((c) => c[0]);
    expect(queryTexts[0]).toBe("BEGIN");
    expect(queryTexts[queryTexts.length - 1]).toBe("COMMIT");
  });

  it("rolls back transaction when version insert fails", async () => {
    const { mockPool, clientQuery, clientRelease } = createMockDb();

    clientQuery
      .mockResolvedValueOnce({ rows: [] }) // BEGIN
      .mockResolvedValueOnce({ rows: [{ id: "t1", raw_text: "old", category: "work" }] })
      .mockRejectedValueOnce(new Error("DB constraint violation")); // INSERT version fails

    const app = createApp(mockPool);
    await request(app)
      .put("/api/thoughts/t1")
      .send({ raw_text: "new" })
      .expect(500);

    const rollback = clientQuery.mock.calls.find((c) => c[0] === "ROLLBACK");
    expect(rollback).toBeDefined();
    expect(clientRelease).toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Unit tests — GET /api/thoughts/:id/versions
// ---------------------------------------------------------------------------
describe("GET /api/thoughts/:id/versions", () => {
  it("returns version history sorted by version_number DESC", async () => {
    const { mockPool, poolQuery } = createMockDb();

    const versions = [
      { id: "v3", thought_id: "t1", version_number: 3, raw_text: "third", category: "work", updated_by: "user-1", created_at: new Date() },
      { id: "v2", thought_id: "t1", version_number: 2, raw_text: "second", category: "work", updated_by: "user-1", created_at: new Date() },
      { id: "v1", thought_id: "t1", version_number: 1, raw_text: "first", category: "personal", updated_by: "user-1", created_at: new Date() },
    ];

    poolQuery
      .mockResolvedValueOnce({ rows: [{ id: "t1" }] }) // ownership check
      .mockResolvedValueOnce({ rows: versions }) // versions select
      .mockResolvedValueOnce({ rows: [{ total: "3" }] }); // count

    const app = createApp(mockPool);
    const res = await request(app).get("/api/thoughts/t1/versions").expect(200);

    expect(res.body.versions).toHaveLength(3);
    expect(res.body.versions[0].version_number).toBe(3);
    expect(res.body.versions[2].version_number).toBe(1);
    expect(res.body.total).toBe(3);
  });

  it("returns 404 when the thought does not exist or belong to user", async () => {
    const { mockPool, poolQuery } = createMockDb();

    poolQuery.mockResolvedValueOnce({ rows: [] });

    const app = createApp(mockPool);
    await request(app).get("/api/thoughts/missing/versions").expect(404);
  });

  it("returns 401 when unauthenticated", async () => {
    const app = express();
    app.use(express.json());
    const { mockPool } = createMockDb();
    app.use("/api/thoughts", createThoughtsRouter(mockPool));

    await request(app).get("/api/thoughts/t1/versions").expect(401);
  });

  it("supports pagination with limit and offset", async () => {
    const { mockPool, poolQuery } = createMockDb();

    poolQuery
      .mockResolvedValueOnce({ rows: [{ id: "t1" }] })
      .mockResolvedValueOnce({ rows: [{ id: "v5", version_number: 5, raw_text: "v5", category: "work", updated_by: "user-1", created_at: new Date() }] })
      .mockResolvedValueOnce({ rows: [{ total: "10" }] });

    const app = createApp(mockPool);
    const res = await request(app)
      .get("/api/thoughts/t1/versions?limit=1&offset=4")
      .expect(200);

    // Verify query was issued with the right limit/offset
    const versionsCall = poolQuery.mock.calls[1];
    expect(versionsCall[1]).toContain(1); // limit
    expect(versionsCall[1]).toContain(4); // offset

    expect(res.body.hasMore).toBe(true); // 4 + 1 < 10
    expect(res.body.limit).toBe(1);
    expect(res.body.offset).toBe(4);
  });

  it("caps limit at 100", async () => {
    const { mockPool, poolQuery } = createMockDb();

    poolQuery
      .mockResolvedValueOnce({ rows: [{ id: "t1" }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ total: "0" }] });

    const app = createApp(mockPool);
    await request(app).get("/api/thoughts/t1/versions?limit=500").expect(200);

    const limitParam = poolQuery.mock.calls[1][1][1];
    expect(limitParam).toBe(100);
  });

  it("includes version_number, timestamp, text preview, and category", async () => {
    const { mockPool, poolQuery } = createMockDb();

    const version = {
      id: "v1",
      thought_id: "t1",
      version_number: 1,
      raw_text: "initial thought text",
      category: "ideas",
      updated_by: "user-1",
      created_at: new Date("2026-01-01T10:00:00Z"),
    };

    poolQuery
      .mockResolvedValueOnce({ rows: [{ id: "t1" }] })
      .mockResolvedValueOnce({ rows: [version] })
      .mockResolvedValueOnce({ rows: [{ total: "1" }] });

    const app = createApp(mockPool);
    const res = await request(app).get("/api/thoughts/t1/versions").expect(200);

    const v = res.body.versions[0];
    expect(v.version_number).toBeDefined();
    expect(v.raw_text).toBeDefined();
    expect(v.category).toBeDefined();
    expect(v.created_at).toBeDefined();
  });
});

// ---------------------------------------------------------------------------
// Integration test — update 3 times, verify 3 versions preserved
// ---------------------------------------------------------------------------
describe("Integration: update thought 3 times → 3 versions preserved", () => {
  it("accumulates a version entry for each successive update", async () => {
    const { mockPool, clientQuery } = createMockDb();

    const makeUpdateMocks = (oldText: string, newText: string) => [
      { rows: [] }, // BEGIN
      { rows: [{ id: "t1", raw_text: oldText, category: "work" }] }, // SELECT
      { rows: [] }, // INSERT thought_versions
      { rows: [{ id: "t1", raw_text: newText, category: "work", status: "categorized", version: 1, updated_at: new Date() }] }, // UPDATE
      { rows: [] }, // audit_log
      { rows: [] }, // COMMIT
    ];

    clientQuery
      .mockResolvedValueOnce(makeUpdateMocks("v1 text", "v2 text")[0])
      .mockResolvedValueOnce(makeUpdateMocks("v1 text", "v2 text")[1])
      .mockResolvedValueOnce(makeUpdateMocks("v1 text", "v2 text")[2])
      .mockResolvedValueOnce(makeUpdateMocks("v1 text", "v2 text")[3])
      .mockResolvedValueOnce(makeUpdateMocks("v1 text", "v2 text")[4])
      .mockResolvedValueOnce(makeUpdateMocks("v1 text", "v2 text")[5])
      // Second update
      .mockResolvedValueOnce(makeUpdateMocks("v2 text", "v3 text")[0])
      .mockResolvedValueOnce(makeUpdateMocks("v2 text", "v3 text")[1])
      .mockResolvedValueOnce(makeUpdateMocks("v2 text", "v3 text")[2])
      .mockResolvedValueOnce(makeUpdateMocks("v2 text", "v3 text")[3])
      .mockResolvedValueOnce(makeUpdateMocks("v2 text", "v3 text")[4])
      .mockResolvedValueOnce(makeUpdateMocks("v2 text", "v3 text")[5])
      // Third update
      .mockResolvedValueOnce(makeUpdateMocks("v3 text", "v4 text")[0])
      .mockResolvedValueOnce(makeUpdateMocks("v3 text", "v4 text")[1])
      .mockResolvedValueOnce(makeUpdateMocks("v3 text", "v4 text")[2])
      .mockResolvedValueOnce(makeUpdateMocks("v3 text", "v4 text")[3])
      .mockResolvedValueOnce(makeUpdateMocks("v3 text", "v4 text")[4])
      .mockResolvedValueOnce(makeUpdateMocks("v3 text", "v4 text")[5]);

    const app = createApp(mockPool);

    await request(app).put("/api/thoughts/t1").send({ raw_text: "v2 text" }).expect(200);
    await request(app).put("/api/thoughts/t1").send({ raw_text: "v3 text" }).expect(200);
    await request(app).put("/api/thoughts/t1").send({ raw_text: "v4 text" }).expect(200);

    // Each call should have issued a BEGIN, a thought_versions INSERT, and a COMMIT
    const versionInserts = clientQuery.mock.calls.filter(
      (call) =>
        typeof call[0] === "string" && call[0].includes("thought_versions")
    );
    expect(versionInserts).toHaveLength(3);

    // Verify the previous states are captured in order
    expect(versionInserts[0][1]).toContain("v1 text");
    expect(versionInserts[1][1]).toContain("v2 text");
    expect(versionInserts[2][1]).toContain("v3 text");
  });
});
