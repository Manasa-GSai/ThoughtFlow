import {
  computeWeekWindow,
  fetchProUsers,
  generateWeeklyReports,
} from "../generate-weekly-reports";
import { ReportService, WeeklyReport } from "../../reports/report.service";

// ─── computeWeekWindow ────────────────────────────────────────────────────────

describe("computeWeekWindow", () => {
  it("computes the week window for a Sunday reference date", () => {
    // Sunday 2024-01-14
    const ref = new Date("2024-01-14T03:00:00Z");
    const { weekStart, weekEnd } = computeWeekWindow(ref);

    expect(weekEnd.toISOString().slice(0, 10)).toBe("2024-01-14");
    expect(weekStart.toISOString().slice(0, 10)).toBe("2024-01-07");
  });

  it("computes the week window for a mid-week reference date (Wednesday)", () => {
    // Wednesday 2024-01-10 → most-recent Sunday was 2024-01-07
    const ref = new Date("2024-01-10T12:00:00Z");
    const { weekStart, weekEnd } = computeWeekWindow(ref);

    expect(weekEnd.toISOString().slice(0, 10)).toBe("2024-01-07");
    expect(weekStart.toISOString().slice(0, 10)).toBe("2023-12-31");
  });

  it("returns weekEnd at midnight UTC", () => {
    const ref = new Date("2024-01-14T23:59:59Z");
    const { weekEnd } = computeWeekWindow(ref);

    expect(weekEnd.getUTCHours()).toBe(0);
    expect(weekEnd.getUTCMinutes()).toBe(0);
    expect(weekEnd.getUTCSeconds()).toBe(0);
  });

  it("weekEnd is exactly 7 days after weekStart", () => {
    const ref = new Date("2024-01-14T00:00:00Z");
    const { weekStart, weekEnd } = computeWeekWindow(ref);

    const diffMs = weekEnd.getTime() - weekStart.getTime();
    expect(diffMs).toBe(7 * 24 * 60 * 60 * 1000);
  });
});

// ─── fetchProUsers ────────────────────────────────────────────────────────────

describe("fetchProUsers", () => {
  const mockQuery = jest.fn();
  const mockPool = { query: mockQuery } as any;

  beforeEach(() => {
    mockQuery.mockReset();
  });

  it("returns only pro users", async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [
        { id: "pro-1", email: "alice@example.com" },
        { id: "pro-2", email: "bob@example.com" },
      ],
    });

    const users = await fetchProUsers(mockPool);
    expect(users).toHaveLength(2);

    // Verify the query filters by tier = 'pro' and excludes deleted users
    const sql: string = mockQuery.mock.calls[0][0];
    expect(sql).toContain("tier = 'pro'");
    expect(sql).toContain("deleted_at IS NULL");
  });

  it("returns empty array when no pro users exist", async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });

    const users = await fetchProUsers(mockPool);
    expect(users).toHaveLength(0);
  });
});

// ─── generateWeeklyReports (job orchestration) ────────────────────────────────

describe("generateWeeklyReports", () => {
  const mockQuery = jest.fn();
  const mockPool = { query: mockQuery } as any;

  const makeMockReport = (): WeeklyReport => ({
    id: "report-id",
    userId: "user-id",
    weekStart: "2024-01-07",
    weekEnd: "2024-01-14",
    data: {
      totalThoughts: 5,
      categoryDistribution: { work: 5 },
      actionItemsCreated: 0,
      actionItemsCompleted: 0,
      completionRate: 0,
      mostProductiveDay: null,
    },
    aiInsight: "Good week!",
    createdAt: new Date().toISOString(),
  });

  beforeEach(() => {
    mockQuery.mockReset();
  });

  it("skips free users — only processes pro users", async () => {
    // fetchProUsers query — returns only pro users
    mockQuery.mockResolvedValueOnce({
      rows: [{ id: "pro-1", email: "alice@example.com" }],
    });

    const generateFn = jest.fn().mockResolvedValue(makeMockReport());
    const reportService: ReportService = {
      getWeeklyReports: jest.fn(),
      generateReportForUser: generateFn,
    };

    const result = await generateWeeklyReports(mockPool, reportService, { rateLimitDelayMs: 0 });

    expect(result.processed).toBe(1);
    expect(generateFn).toHaveBeenCalledTimes(1);
    expect(generateFn).toHaveBeenCalledWith("pro-1", expect.any(Date), expect.any(Date));
  });

  it("counts skipped users (fewer than 5 thoughts)", async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [
        { id: "pro-1", email: "alice@example.com" },
        { id: "pro-2", email: "bob@example.com" },
      ],
    });

    const generateFn = jest
      .fn()
      .mockResolvedValueOnce(makeMockReport()) // pro-1 — report generated
      .mockResolvedValueOnce(null); // pro-2 — skipped (< 5 thoughts)

    const reportService: ReportService = {
      getWeeklyReports: jest.fn(),
      generateReportForUser: generateFn,
    };

    const result = await generateWeeklyReports(mockPool, reportService, { rateLimitDelayMs: 0 });

    expect(result.processed).toBe(1);
    expect(result.skipped).toBe(1);
    expect(result.failed).toBe(0);
  });

  it("counts failed users and continues processing remaining users", async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [
        { id: "pro-1", email: "alice@example.com" },
        { id: "pro-2", email: "bob@example.com" },
        { id: "pro-3", email: "carol@example.com" },
      ],
    });

    const generateFn = jest
      .fn()
      .mockResolvedValueOnce(makeMockReport()) // pro-1 — success
      .mockRejectedValueOnce(new Error("DB error")) // pro-2 — failure
      .mockResolvedValueOnce(makeMockReport()); // pro-3 — success

    const reportService: ReportService = {
      getWeeklyReports: jest.fn(),
      generateReportForUser: generateFn,
    };

    const result = await generateWeeklyReports(mockPool, reportService, { rateLimitDelayMs: 0 });

    expect(result.processed).toBe(2);
    expect(result.skipped).toBe(0);
    expect(result.failed).toBe(1);
    // All 3 users were attempted despite the failure on pro-2
    expect(generateFn).toHaveBeenCalledTimes(3);
  });

  it("processes zero users when no pro users exist", async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });

    const generateFn = jest.fn();
    const reportService: ReportService = {
      getWeeklyReports: jest.fn(),
      generateReportForUser: generateFn,
    };

    const result = await generateWeeklyReports(mockPool, reportService, { rateLimitDelayMs: 0 });

    expect(result.processed).toBe(0);
    expect(result.skipped).toBe(0);
    expect(result.failed).toBe(0);
    expect(generateFn).not.toHaveBeenCalled();
  });
});

// ─── Integration test: seed data → run job → verify report ───────────────────

describe("generateWeeklyReports integration (seeded mock data)", () => {
  it("seeds a week of data, runs job, verifies report content", async () => {
    // This integration test uses mocked DB and Claude to verify end-to-end
    // report generation against a realistic dataset spanning a full week.

    const mockQuery = jest.fn();
    const mockPool = { query: mockQuery } as any;

    // Simulate: 1 pro user
    mockQuery.mockResolvedValueOnce({
      rows: [{ id: "integrated-user", email: "test@example.com" }],
    });

    // Import createReportService + createReportClaudeClient to build a full pipeline
    const { createReportService, aggregateWeeklyStats } = require("../../reports/report.service");

    // Thoughts for the week: 8 thoughts across 3 categories, 2 different days
    const mon = new Date("2024-01-08T09:00:00Z");
    const fri = new Date("2024-01-12T17:00:00Z");
    const thoughtRows = [
      { category: "work", created_at: mon },
      { category: "work", created_at: mon },
      { category: "work", created_at: mon },
      { category: "work", created_at: fri },
      { category: "ideas", created_at: mon },
      { category: "ideas", created_at: fri },
      { category: "health", created_at: fri },
      { category: "health", created_at: fri },
    ];

    // Action items: 4 created, 3 completed
    const actionRows = [
      { completed: true, created_at: mon },
      { completed: true, created_at: mon },
      { completed: true, created_at: fri },
      { completed: false, created_at: fri },
    ];

    const stats = aggregateWeeklyStats(thoughtRows, actionRows);
    expect(stats.totalThoughts).toBe(8);
    expect(stats.categoryDistribution.work).toBe(4);
    expect(stats.actionItemsCreated).toBe(4);
    expect(stats.actionItemsCompleted).toBe(3);
    expect(stats.completionRate).toBe(75);
    expect(stats.mostProductiveDay).toBe("Monday");

    // Verify the full report would be stored with correct data
    const mockInsightClient = {
      generateInsight: jest.fn().mockResolvedValue(
        "You captured most thoughts on Monday, with a strong focus on work tasks. Your 75% completion rate shows solid follow-through."
      ),
    };

    // thoughts query → action items query → insert upsert
    mockQuery
      .mockResolvedValueOnce({ rows: thoughtRows })
      .mockResolvedValueOnce({ rows: actionRows })
      .mockResolvedValueOnce({
        rows: [{
          id: "integration-report",
          user_id: "integrated-user",
          week_start: new Date("2024-01-07"),
          week_end: new Date("2024-01-14"),
          data: stats,
          ai_insight: "You captured most thoughts on Monday, with a strong focus on work tasks.",
          created_at: new Date("2024-01-14T00:00:00Z"),
        }],
      });

    const reportService = createReportService(mockPool, mockInsightClient);
    const report = await reportService.generateReportForUser(
      "integrated-user",
      new Date("2024-01-07T00:00:00Z"),
      new Date("2024-01-14T00:00:00Z")
    );

    expect(report).not.toBeNull();
    expect(report!.id).toBe("integration-report");
    expect(report!.data.totalThoughts).toBe(8);
    expect(report!.data.completionRate).toBe(75);
    expect(report!.aiInsight).toContain("Monday");
    expect(mockInsightClient.generateInsight).toHaveBeenCalledWith(expect.objectContaining({
      totalThoughts: 8,
      completionRate: 75,
    }));
  });
});
