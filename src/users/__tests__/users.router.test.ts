import express from "express";
import request from "supertest";
import { createUsersRouter } from "../users.router";

// ---------------------------------------------------------------------------
// Setup helpers
// ---------------------------------------------------------------------------

const mockQuery = jest.fn();
const mockPool = { query: mockQuery } as any;

// Mock auto-archive to isolate router tests from job internals
jest.mock("../../jobs/auto-archive", () => ({
  unarchiveThoughtsForUser: jest.fn(),
}));
import { unarchiveThoughtsForUser } from "../../jobs/auto-archive";
const mockUnarchive = unarchiveThoughtsForUser as jest.MockedFunction<typeof unarchiveThoughtsForUser>;

const createApp = (userOverride?: any) => {
  const app = express();
  app.use(express.json());
  app.use((req: any, _res, next) => {
    req.user = userOverride || { id: "user-1", tier: "free" };
    next();
  });
  app.use("/api/users", createUsersRouter(mockPool));
  return app;
};

// ---------------------------------------------------------------------------
// GET /api/users/me
// ---------------------------------------------------------------------------

describe("GET /api/users/me", () => {
  beforeEach(() => {
    mockQuery.mockReset();
    mockUnarchive.mockReset();
  });

  it("returns user profile with archivedCount", async () => {
    mockQuery
      .mockResolvedValueOnce({
        rows: [
          {
            id: "user-1",
            email: "a@b.com",
            display_name: "Alice",
            tier: "free",
            created_at: new Date("2026-01-01"),
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [{ archived_count: 7 }] });

    const app = createApp();
    const res = await request(app).get("/api/users/me").expect(200);

    expect(res.body.id).toBe("user-1");
    expect(res.body.archivedCount).toBe(7);
    expect(res.body.tier).toBe("free");
  });

  it("returns archivedCount=0 when no archived thoughts exist", async () => {
    mockQuery
      .mockResolvedValueOnce({
        rows: [{ id: "user-1", email: "a@b.com", display_name: "Alice", tier: "pro", created_at: new Date() }],
      })
      .mockResolvedValueOnce({ rows: [{ archived_count: 0 }] });

    const app = createApp();
    const res = await request(app).get("/api/users/me").expect(200);
    expect(res.body.archivedCount).toBe(0);
  });

  it("returns 404 when user not found in DB", async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ archived_count: 0 }] });

    const app = createApp();
    await request(app).get("/api/users/me").expect(404);
  });

  it("returns 401 when not authenticated", async () => {
    const app = express();
    app.use(express.json());
    app.use("/api/users", createUsersRouter(mockPool));

    await request(app).get("/api/users/me").expect(401);
  });

  it("archived_count query filters by status=archived and excludes deleted thoughts", async () => {
    mockQuery
      .mockResolvedValueOnce({
        rows: [{ id: "user-1", email: "a@b.com", display_name: "Alice", tier: "free", created_at: new Date() }],
      })
      .mockResolvedValueOnce({ rows: [{ archived_count: 2 }] });

    const app = createApp();
    await request(app).get("/api/users/me").expect(200);

    // Second query is the archived count query
    const sql: string = mockQuery.mock.calls[1][0];
    expect(sql).toContain("status = 'archived'");
    expect(sql).toContain("deleted_at IS NULL");
  });
});

// ---------------------------------------------------------------------------
// POST /api/users/me/upgrade
// ---------------------------------------------------------------------------

describe("POST /api/users/me/upgrade", () => {
  beforeEach(() => {
    mockQuery.mockReset();
    mockUnarchive.mockReset();
  });

  it("upgrades free user to pro and unarchives thoughts", async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [{ id: "user-1", tier: "free" }] }) // lookup
      .mockResolvedValueOnce({ rows: [{ id: "user-1", email: "a@b.com", display_name: "Alice", tier: "pro" }] }); // update
    mockUnarchive.mockResolvedValueOnce(5);

    const app = createApp();
    const res = await request(app)
      .post("/api/users/me/upgrade")
      .send({ targetTier: "pro" })
      .expect(200);

    expect(res.body.tier).toBe("pro");
    expect(res.body.unarchivedCount).toBe(5);
    expect(mockUnarchive).toHaveBeenCalledWith(mockPool, "user-1");
  });

  it("upgrades free user to enterprise and unarchives thoughts", async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [{ id: "user-1", tier: "free" }] })
      .mockResolvedValueOnce({ rows: [{ id: "user-1", email: "a@b.com", display_name: "Alice", tier: "enterprise" }] });
    mockUnarchive.mockResolvedValueOnce(3);

    const app = createApp();
    const res = await request(app)
      .post("/api/users/me/upgrade")
      .send({ targetTier: "enterprise" })
      .expect(200);

    expect(res.body.tier).toBe("enterprise");
    expect(res.body.unarchivedCount).toBe(3);
  });

  it("does NOT call unarchive when upgrading pro to enterprise (not from free)", async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [{ id: "user-1", tier: "pro" }] })
      .mockResolvedValueOnce({ rows: [{ id: "user-1", email: "a@b.com", display_name: "Alice", tier: "enterprise" }] });

    const app = createApp({ id: "user-1", tier: "pro" });
    const res = await request(app)
      .post("/api/users/me/upgrade")
      .send({ targetTier: "enterprise" })
      .expect(200);

    expect(res.body.unarchivedCount).toBe(0);
    expect(mockUnarchive).not.toHaveBeenCalled();
  });

  it("returns 400 when targetTier is missing", async () => {
    const app = createApp();
    await request(app).post("/api/users/me/upgrade").send({}).expect(400);
  });

  it("returns 400 when targetTier is invalid", async () => {
    const app = createApp();
    await request(app)
      .post("/api/users/me/upgrade")
      .send({ targetTier: "gold" })
      .expect(400);
  });

  it("returns 400 when targetTier is free (downgrade not allowed via this endpoint)", async () => {
    const app = createApp();
    await request(app)
      .post("/api/users/me/upgrade")
      .send({ targetTier: "free" })
      .expect(400);
  });

  it("returns 200 with unarchivedCount=0 when tier is already pro", async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ id: "user-1", tier: "pro" }] });

    const app = createApp({ id: "user-1", tier: "pro" });
    const res = await request(app)
      .post("/api/users/me/upgrade")
      .send({ targetTier: "pro" })
      .expect(200);

    expect(res.body.unarchivedCount).toBe(0);
    expect(mockUnarchive).not.toHaveBeenCalled();
  });

  it("returns 404 when user not found in DB", async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });

    const app = createApp();
    await request(app)
      .post("/api/users/me/upgrade")
      .send({ targetTier: "pro" })
      .expect(404);
  });

  it("returns 401 when not authenticated", async () => {
    const app = express();
    app.use(express.json());
    app.use("/api/users", createUsersRouter(mockPool));

    await request(app)
      .post("/api/users/me/upgrade")
      .send({ targetTier: "pro" })
      .expect(401);
  });
});
