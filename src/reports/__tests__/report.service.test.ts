import { aggregateWeeklyStats, createReportService } from "../report.service";
import { ReportClaudeClient, WeeklyReportStats, buildInsightPrompt } from "../report-claude.client";

// ─── Helpers ─────────────────────────────────────────────────────────────────

const makeThought = (category: string | null, created_at: Date) => ({ category, created_at });
const makeActionItem = (completed: boolean, created_at: Date) => ({ completed, created_at });

const tuesday = new Date("2024-01-09T10:00:00Z"); // Tuesday
const wednesday = new Date("2024-01-10T09:00:00Z");
const thursday = new Date("2024-01-11T14:00:00Z");

// ─── aggregateWeeklyStats ─────────────────────────────────────────────────────

describe("aggregateWeeklyStats", () => {
  it("counts thoughts by category", () => {
    const thoughts = [
      makeThought("work", tuesday),
      makeThought("work", tuesday),
      makeThought("ideas", wednesday),
      makeThought(null, thursday), // null category → 'uncategorized'
    ];
    const stats = aggregateWeeklyStats(thoughts, []);

    expect(stats.totalThoughts).toBe(4);
    expect(stats.categoryDistribution).toEqual({
      work: 2,
      ideas: 1,
      uncategorized: 1,
    });
  });

  it("returns most productive day as the day with most thoughts", () => {
    const thoughts = [
      makeThought("work", tuesday),
      makeThought("work", tuesday),
      makeThought("work", tuesday), // 3 on Tuesday
      makeThought("ideas", wednesday), // 1 on Wednesday
    ];
    const stats = aggregateWeeklyStats(thoughts, []);
    expect(stats.mostProductiveDay).toBe("Tuesday");
  });

  it("calculates action item completion rate", () => {
    const actionItems = [
      makeActionItem(true, tuesday),
      makeActionItem(true, tuesday),
      makeActionItem(false, wednesday),
      makeActionItem(false, wednesday),
    ];
    const stats = aggregateWeeklyStats([], actionItems);

    expect(stats.actionItemsCreated).toBe(4);
    expect(stats.actionItemsCompleted).toBe(2);
    expect(stats.completionRate).toBe(50);
  });

  it("returns 0% completion rate when no action items exist", () => {
    const stats = aggregateWeeklyStats([], []);
    expect(stats.completionRate).toBe(0);
    expect(stats.actionItemsCreated).toBe(0);
  });

  it("returns null mostProductiveDay when no thoughts exist", () => {
    const stats = aggregateWeeklyStats([], []);
    expect(stats.mostProductiveDay).toBeNull();
  });

  it("handles 100% completion rate", () => {
    const actionItems = [
      makeActionItem(true, tuesday),
      makeActionItem(true, wednesday),
    ];
    const stats = aggregateWeeklyStats([], actionItems);
    expect(stats.completionRate).toBe(100);
  });
});

// ─── buildInsightPrompt ───────────────────────────────────────────────────────

describe("buildInsightPrompt", () => {
  const sampleStats: WeeklyReportStats = {
    totalThoughts: 10,
    categoryDistribution: { work: 6, ideas: 3, health: 1 },
    actionItemsCreated: 5,
    actionItemsCompleted: 3,
    completionRate: 60,
    mostProductiveDay: "Tuesday",
  };

  it("includes total thoughts and completion rate in the prompt", () => {
    const prompt = buildInsightPrompt(sampleStats);
    expect(prompt).toContain("10");
    expect(prompt).toContain("60%");
    expect(prompt).toContain("Tuesday");
  });

  it("lists categories sorted by count descending", () => {
    const prompt = buildInsightPrompt(sampleStats);
    const workIdx = prompt.indexOf("work");
    const ideasIdx = prompt.indexOf("ideas");
    const healthIdx = prompt.indexOf("health");
    // work (6) should appear before ideas (3) before health (1)
    expect(workIdx).toBeLessThan(ideasIdx);
    expect(ideasIdx).toBeLessThan(healthIdx);
  });

  it("shows N/A when mostProductiveDay is null", () => {
    const prompt = buildInsightPrompt({ ...sampleStats, mostProductiveDay: null });
    expect(prompt).toContain("N/A");
  });

  it("requests exactly 2-3 sentences in the prompt", () => {
    const prompt = buildInsightPrompt(sampleStats);
    expect(prompt).toContain("2-3 sentences");
  });
});

// ─── ReportService ────────────────────────────────────────────────────────────

const mockQuery = jest.fn();
const mockPool = { query: mockQuery } as any;

const mockClaudeClient: ReportClaudeClient = {
  generateInsight: jest.fn().mockResolvedValue("You captured lots of work thoughts this week."),
};

const weekStart = new Date("2024-01-07T00:00:00Z"); // Sunday
const weekEnd = new Date("2024-01-14T00:00:00Z"); // next Sunday

describe("ReportService.generateReportForUser", () => {
  beforeEach(() => {
    mockQuery.mockReset();
    (mockClaudeClient.generateInsight as jest.Mock).mockReset();
    (mockClaudeClient.generateInsight as jest.Mock).mockResolvedValue(
      "You captured lots of work thoughts this week."
    );
  });

  it("returns null when user has fewer than 5 thoughts", async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [
        { category: "work", created_at: tuesday },
        { category: "work", created_at: wednesday },
        { category: "ideas", created_at: thursday },
        { category: "health", created_at: tuesday },
      ],
    });

    const service = createReportService(mockPool, mockClaudeClient);
    const result = await service.generateReportForUser("user-1", weekStart, weekEnd);

    expect(result).toBeNull();
    expect(mockClaudeClient.generateInsight).not.toHaveBeenCalled();
  });

  it("generates and stores a report for a user with ≥5 thoughts", async () => {
    // 5 thoughts query
    mockQuery
      .mockResolvedValueOnce({
        rows: [
          { category: "work", created_at: tuesday },
          { category: "work", created_at: tuesday },
          { category: "work", created_at: tuesday },
          { category: "ideas", created_at: wednesday },
          { category: "health", created_at: thursday },
        ],
      })
      // action items query
      .mockResolvedValueOnce({
        rows: [
          { completed: true, created_at: tuesday },
          { completed: false, created_at: wednesday },
        ],
      })
      // insert/upsert result
      .mockResolvedValueOnce({
        rows: [
          {
            id: "report-uuid",
            user_id: "user-1",
            week_start: new Date("2024-01-07"),
            week_end: new Date("2024-01-14"),
            data: {
              totalThoughts: 5,
              categoryDistribution: { work: 3, ideas: 1, health: 1 },
              actionItemsCreated: 2,
              actionItemsCompleted: 1,
              completionRate: 50,
              mostProductiveDay: "Tuesday",
            },
            ai_insight: "You captured lots of work thoughts this week.",
            created_at: new Date("2024-01-14T00:00:00Z"),
          },
        ],
      });

    const service = createReportService(mockPool, mockClaudeClient);
    const report = await service.generateReportForUser("user-1", weekStart, weekEnd);

    expect(report).not.toBeNull();
    expect(report!.id).toBe("report-uuid");
    expect(report!.data.totalThoughts).toBe(5);
    expect(report!.aiInsight).toBe("You captured lots of work thoughts this week.");
    expect(mockClaudeClient.generateInsight).toHaveBeenCalledTimes(1);
  });

  it("stores report even when Claude AI insight generation fails", async () => {
    (mockClaudeClient.generateInsight as jest.Mock).mockRejectedValueOnce(
      new Error("Claude API unavailable")
    );

    mockQuery
      .mockResolvedValueOnce({
        rows: Array(5).fill({ category: "work", created_at: tuesday }),
      })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({
        rows: [
          {
            id: "report-uuid-2",
            user_id: "user-1",
            week_start: new Date("2024-01-07"),
            week_end: new Date("2024-01-14"),
            data: {
              totalThoughts: 5,
              categoryDistribution: { work: 5 },
              actionItemsCreated: 0,
              actionItemsCompleted: 0,
              completionRate: 0,
              mostProductiveDay: "Tuesday",
            },
            ai_insight: null,
            created_at: new Date("2024-01-14T00:00:00Z"),
          },
        ],
      });

    const service = createReportService(mockPool, mockClaudeClient);
    const report = await service.generateReportForUser("user-1", weekStart, weekEnd);

    // Report saved with null insight — AI failure is non-blocking
    expect(report).not.toBeNull();
    expect(report!.aiInsight).toBeNull();
  });

  it("queries thoughts without raw_text to protect user privacy", async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });

    const service = createReportService(mockPool, mockClaudeClient);
    await service.generateReportForUser("user-1", weekStart, weekEnd);

    const thoughtsQuery: string = mockQuery.mock.calls[0][0];
    // raw_text must never be selected in the report query — reports are aggregate-only
    expect(thoughtsQuery).not.toContain("raw_text");
    expect(thoughtsQuery).toContain("category");
    expect(thoughtsQuery).toContain("created_at");
  });
});

describe("ReportService.getWeeklyReports", () => {
  beforeEach(() => {
    mockQuery.mockReset();
  });

  it("returns latest and full history", async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [
        {
          id: "r1",
          user_id: "user-1",
          week_start: new Date("2024-01-14"),
          week_end: new Date("2024-01-21"),
          data: { totalThoughts: 7, categoryDistribution: {}, actionItemsCreated: 0, actionItemsCompleted: 0, completionRate: 0, mostProductiveDay: null },
          ai_insight: "Great week!",
          created_at: new Date("2024-01-21T00:00:00Z"),
        },
        {
          id: "r2",
          user_id: "user-1",
          week_start: new Date("2024-01-07"),
          week_end: new Date("2024-01-14"),
          data: { totalThoughts: 5, categoryDistribution: {}, actionItemsCreated: 0, actionItemsCompleted: 0, completionRate: 0, mostProductiveDay: null },
          ai_insight: "Solid start!",
          created_at: new Date("2024-01-14T00:00:00Z"),
        },
      ],
    });

    const service = createReportService(mockPool, mockClaudeClient);
    const result = await service.getWeeklyReports("user-1");

    expect(result.latest).not.toBeNull();
    expect(result.latest!.id).toBe("r1");
    expect(result.reports).toHaveLength(2);
    expect(result.reports[0].id).toBe("r1");
    expect(result.reports[1].id).toBe("r2");
  });

  it("returns null latest when no reports exist", async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });

    const service = createReportService(mockPool, mockClaudeClient);
    const result = await service.getWeeklyReports("user-1");

    expect(result.latest).toBeNull();
    expect(result.reports).toHaveLength(0);
  });
});
