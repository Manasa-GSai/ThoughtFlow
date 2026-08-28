/**
 * Integration tests for the user GDPR router.
 *
 * All DB calls are mocked via a fake Pool. Tests cover:
 * - GET /api/user/export → 200 with ZIP content-type and body
 * - DELETE /api/user/data → 202 with grace period info
 * - POST /api/user/data/cancel-deletion → 200
 * - Auth enforcement (401 when req.user not set)
 * - Error cases (409 Conflict, 404 Not Found)
 */
import express from "express";
import request from "supertest";
import { createUserRouter } from "../user.router";

// ---------------------------------------------------------------------------
// Test app factory
// ---------------------------------------------------------------------------

function createTestApp(userOverride?: any, mockQuery?: jest.Mock) {
  const app = express();
  app.use(express.json());

  if (userOverride !== undefined) {
    app.use((req: any, _res, next) => {
      req.user = userOverride;
      next();
    });
  }

  const pool = { query: mockQuery ?? jest.fn() } as any;
  app.use("/api/user", createUserRouter(pool));

  return app;
}

const DEFAULT_USER = { id: "user-1", email: "alice@example.com", tier: "pro" };

// ---------------------------------------------------------------------------
// GET /api/user/export
// ---------------------------------------------------------------------------
describe("GET /api/user/export", () => {
  it("returns 401 when not authenticated", async () => {
    // No user set — req.user is undefined
    const app = createTestApp(undefined);
    const res = await request(app).get("/api/user/export");
    expect(res.status).toBe(401);
  });

  it("returns a ZIP file with correct headers", async () => {
    const mockQuery = jest.fn().mockResolvedValue({ rows: [] });
    const app = createTestApp(DEFAULT_USER, mockQuery);

    const res = await request(app).get("/api/user/export");

    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toContain("application/zip");
    expect(res.headers["content-disposition"]).toMatch(/attachment.*\.zip/);
  });

  it("ZIP body starts with PK signature", async () => {
    const mockQuery = jest.fn().mockResolvedValue({ rows: [] });
    const app = createTestApp(DEFAULT_USER, mockQuery);

    const res = await request(app).get("/api/user/export").buffer(true);

    // First 4 bytes = 0x50 0x4B 0x03 0x04 (ZIP local file header)
    expect(res.body[0]).toBe(0x50);
    expect(res.body[1]).toBe(0x4b);
  });

  it("queries all four data tables", async () => {
    const mockQuery = jest.fn().mockResolvedValue({ rows: [] });
    const app = createTestApp(DEFAULT_USER, mockQuery);

    await request(app).get("/api/user/export");

    const sqls: string[] = mockQuery.mock.calls.map((args) => args[0] as string);
    expect(sqls.some((s) => s.includes("FROM thoughts"))).toBe(true);
    expect(sqls.some((s) => s.includes("FROM action_items"))).toBe(true);
    expect(sqls.some((s) => s.includes("FROM custom_categories"))).toBe(true);
    expect(sqls.some((s) => s.includes("FROM audit_log"))).toBe(true);
  });

  it("logs a data_export audit entry", async () => {
    const mockQuery = jest.fn().mockResolvedValue({ rows: [] });
    const app = createTestApp(DEFAULT_USER, mockQuery);

    await request(app).get("/api/user/export");

    const sqls: string[] = mockQuery.mock.calls.map((args) => args[0] as string);
    expect(sqls.some((s) => s.includes("data_export"))).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// DELETE /api/user/data
// ---------------------------------------------------------------------------
describe("DELETE /api/user/data", () => {
  it("returns 401 when not authenticated", async () => {
    const app = createTestApp(undefined);
    const res = await request(app).delete("/api/user/data");
    expect(res.status).toBe(401);
  });

  it("returns 202 with grace period info on success", async () => {
    const scheduledAt = new Date(Date.now() + 30 * 86400_000);
    let callCount = 0;
    const mockQuery = jest.fn().mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        // SELECT user
        return Promise.resolve({
          rows: [{ id: "user-1", deletion_requested_at: null, is_active: true }],
        });
      }
      if (callCount === 2) {
        // UPDATE
        return Promise.resolve({
          rows: [
            {
              deletion_requested_at: new Date(),
              deletion_scheduled_at: scheduledAt,
              is_active: false,
            },
          ],
        });
      }
      return Promise.resolve({ rows: [] });
    });

    const app = createTestApp(DEFAULT_USER, mockQuery);
    const res = await request(app).delete("/api/user/data");

    expect(res.status).toBe(202);
    expect(res.body.gracePeriodDays).toBe(30);
    expect(res.body.deletionScheduledAt).toBeDefined();
    expect(res.body.message).toContain("30-day");
  });

  it("returns 409 if deletion is already requested", async () => {
    const mockQuery = jest.fn().mockResolvedValue({
      rows: [{ id: "user-1", deletion_requested_at: new Date(), is_active: false }],
    });
    const app = createTestApp(DEFAULT_USER, mockQuery);

    const res = await request(app).delete("/api/user/data");

    expect(res.status).toBe(409);
  });

  it("returns 404 if user not found", async () => {
    const mockQuery = jest.fn().mockResolvedValue({ rows: [] });
    const app = createTestApp(DEFAULT_USER, mockQuery);

    const res = await request(app).delete("/api/user/data");

    expect(res.status).toBe(404);
  });
});

// ---------------------------------------------------------------------------
// POST /api/user/data/cancel-deletion
// ---------------------------------------------------------------------------
describe("POST /api/user/data/cancel-deletion", () => {
  it("returns 401 when not authenticated", async () => {
    const app = createTestApp(undefined);
    const res = await request(app).post("/api/user/data/cancel-deletion");
    expect(res.status).toBe(401);
  });

  it("returns 200 on successful cancellation", async () => {
    let callCount = 0;
    const mockQuery = jest.fn().mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        // SELECT user — has pending deletion
        return Promise.resolve({
          rows: [{ id: "user-1", deletion_requested_at: new Date(), is_active: false }],
        });
      }
      return Promise.resolve({ rows: [] });
    });

    const app = createTestApp(DEFAULT_USER, mockQuery);
    const res = await request(app).post("/api/user/data/cancel-deletion");

    expect(res.status).toBe(200);
    expect(res.body.message).toContain("cancelled");
  });

  it("returns 409 if no deletion is pending", async () => {
    const mockQuery = jest.fn().mockResolvedValue({
      rows: [{ id: "user-1", deletion_requested_at: null, is_active: true }],
    });
    const app = createTestApp(DEFAULT_USER, mockQuery);

    const res = await request(app).post("/api/user/data/cancel-deletion");

    expect(res.status).toBe(409);
  });

  it("returns 404 if user not found", async () => {
    const mockQuery = jest.fn().mockResolvedValue({ rows: [] });
    const app = createTestApp(DEFAULT_USER, mockQuery);

    const res = await request(app).post("/api/user/data/cancel-deletion");

    expect(res.status).toBe(404);
  });
});

// ---------------------------------------------------------------------------
// Integration: create user with data, export, delete, cancel
// ---------------------------------------------------------------------------
describe("Full GDPR lifecycle (mock DB)", () => {
  it("exports then initiates deletion gracefully", async () => {
    const scheduledAt = new Date(Date.now() + 30 * 86400_000);
    let selectCallCount = 0;
    const mockQuery = jest.fn().mockImplementation((sql: string) => {
      // Export queries: thoughts, action_items, custom_categories, audit_log, audit INSERT
      if (sql.includes("FROM thoughts")) return Promise.resolve({ rows: [{ id: "t1", raw_text: "a thought" }] });
      if (sql.includes("FROM action_items")) return Promise.resolve({ rows: [] });
      if (sql.includes("FROM custom_categories")) return Promise.resolve({ rows: [] });
      if (sql.includes("FROM audit_log")) return Promise.resolve({ rows: [] });
      if (sql.includes("data_export")) return Promise.resolve({ rows: [] });
      // Deletion queries
      if (sql.includes("deletion_requested_at") && sql.includes("SELECT")) {
        selectCallCount++;
        // First time: no pending deletion
        return Promise.resolve({
          rows: [{ id: "user-1", deletion_requested_at: null, is_active: true }],
        });
      }
      if (sql.includes("UPDATE users") && sql.includes("deletion_scheduled_at")) {
        return Promise.resolve({
          rows: [{ deletion_requested_at: new Date(), deletion_scheduled_at: scheduledAt, is_active: false }],
        });
      }
      return Promise.resolve({ rows: [] });
    });

    const app = createTestApp(DEFAULT_USER, mockQuery);

    // Export
    const exportRes = await request(app).get("/api/user/export");
    expect(exportRes.status).toBe(200);
    expect(exportRes.headers["content-type"]).toContain("application/zip");

    // Initiate deletion
    const deleteRes = await request(app).delete("/api/user/data");
    expect(deleteRes.status).toBe(202);
    expect(deleteRes.body.gracePeriodDays).toBe(30);
  });
});
