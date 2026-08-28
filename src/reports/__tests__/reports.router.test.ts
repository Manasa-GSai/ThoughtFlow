import express from "express";
import request from "supertest";
import { createReportsRouter } from "../reports.router";
import { ReportClaudeClient } from "../report-claude.client";

const mockQuery = jest.fn();
const mockPool = { query: mockQuery } as any;

const mockClaudeClient: ReportClaudeClient = {
  generateInsight: jest.fn().mockResolvedValue("Great week!"),
};

const makeReport = (id: string) => ({
  id,
  user_id: "user-1",
  week_start: new Date("2024-01-07"),
  week_end: new Date("2024-01-14"),
  data: {
    totalThoughts: 7,
    categoryDistribution: { work: 5, ideas: 2 },
    actionItemsCreated: 3,
    actionItemsCompleted: 2,
    completionRate: 67,
    mostProductiveDay: "Monday",
  },
  ai_insight: "You had a great week focused on work!",
  created_at: new Date("2024-01-14T00:00:00Z"),
});

// ─── App factory for tests ────────────────────────────────────────────────────

const createTestApp = (userOverride?: Partial<{ id: string; tier: string }>) => {
  const app = express();
  app.use(express.json());
  app.use((req: any, _res: any, next: any) => {
    req.user = { id: "user-1", tier: "pro", ...userOverride };
    next();
  });
  app.use("/api/reports", createReportsRouter(mockPool, mockClaudeClient));
  return app;
};

// ─── GET /api/reports/weekly ──────────────────────────────────────────────────

describe("GET /api/reports/weekly", () => {
  beforeEach(() => {
    mockQuery.mockReset();
  });

  it("returns 200 with latest and reports array for Pro users", async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [makeReport("r1"), makeReport("r2")],
    });

    const app = createTestApp();
    const res = await request(app).get("/api/reports/weekly").expect(200);

    expect(res.body.latest).toBeDefined();
    expect(res.body.latest.id).toBe("r1");
    expect(res.body.reports).toHaveLength(2);
  });

  it("returns 200 with null latest when no reports exist", async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });

    const app = createTestApp();
    const res = await request(app).get("/api/reports/weekly").expect(200);

    expect(res.body.latest).toBeNull();
    expect(res.body.reports).toHaveLength(0);
  });

  it("returns 403 for Free tier users", async () => {
    const app = createTestApp({ tier: "free" });
    const res = await request(app).get("/api/reports/weekly").expect(403);

    expect(res.body.error).toContain("Pro feature");
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it("returns 401 when no user is authenticated", async () => {
    const app = express();
    app.use(express.json());
    // No user middleware — simulates unauthenticated request
    app.use("/api/reports", createReportsRouter(mockPool, mockClaudeClient));

    const res = await request(app).get("/api/reports/weekly").expect(401);
    expect(res.body.error).toContain("Authentication required");
  });

  it("returns correct report shape with all required fields", async () => {
    mockQuery.mockResolvedValueOnce({ rows: [makeReport("r1")] });

    const app = createTestApp();
    const res = await request(app).get("/api/reports/weekly").expect(200);

    const report = res.body.latest;
    expect(report).toHaveProperty("id");
    expect(report).toHaveProperty("userId");
    expect(report).toHaveProperty("weekStart");
    expect(report).toHaveProperty("weekEnd");
    expect(report).toHaveProperty("data");
    expect(report.data).toHaveProperty("totalThoughts");
    expect(report.data).toHaveProperty("categoryDistribution");
    expect(report.data).toHaveProperty("actionItemsCreated");
    expect(report.data).toHaveProperty("actionItemsCompleted");
    expect(report.data).toHaveProperty("completionRate");
    expect(report).toHaveProperty("aiInsight");
    expect(report).toHaveProperty("createdAt");
  });
});
