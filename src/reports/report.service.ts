import { Pool } from "pg";
import { ReportClaudeClient, WeeklyReportStats } from "./report-claude.client";

export interface WeeklyReport {
  id: string;
  userId: string;
  weekStart: string;
  weekEnd: string;
  data: WeeklyReportStats;
  aiInsight: string | null;
  createdAt: string;
}

export interface WeeklyReportsResponse {
  latest: WeeklyReport | null;
  reports: WeeklyReport[];
}

export interface ReportService {
  getWeeklyReports(userId: string): Promise<WeeklyReportsResponse>;
  generateReportForUser(userId: string, weekStart: Date, weekEnd: Date): Promise<WeeklyReport | null>;
}

const DAYS_OF_WEEK = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const mapRow = (row: Record<string, unknown>): WeeklyReport => ({
  id: row.id as string,
  userId: row.user_id as string,
  weekStart: String(row.week_start).slice(0, 10),
  weekEnd: String(row.week_end).slice(0, 10),
  data: row.data as WeeklyReportStats,
  aiInsight: row.ai_insight as string | null,
  createdAt: (row.created_at as Date).toISOString(),
});

/**
 * Aggregates a user's thoughts and action items into weekly statistics.
 * Raw thought content is never included — only category counts and action item metrics.
 */
export function aggregateWeeklyStats(
  thoughtRows: Array<{ category: string | null; created_at: Date }>,
  actionItemRows: Array<{ completed: boolean; created_at: Date }>
): WeeklyReportStats {
  const categoryDistribution: Record<string, number> = {};
  const dayCounts: Record<number, number> = {};

  for (const row of thoughtRows) {
    const cat = row.category ?? "uncategorized";
    categoryDistribution[cat] = (categoryDistribution[cat] ?? 0) + 1;

    const dayOfWeek = new Date(row.created_at).getDay();
    dayCounts[dayOfWeek] = (dayCounts[dayOfWeek] ?? 0) + 1;
  }

  // Identify the day of the week with the most thoughts captured
  let mostProductiveDay: string | null = null;
  let maxCount = 0;
  for (const [day, count] of Object.entries(dayCounts)) {
    if (count > maxCount) {
      maxCount = count;
      mostProductiveDay = DAYS_OF_WEEK[Number(day)] ?? null;
    }
  }

  const actionItemsCreated = actionItemRows.length;
  const actionItemsCompleted = actionItemRows.filter((r) => r.completed).length;
  const completionRate =
    actionItemsCreated > 0
      ? Math.round((actionItemsCompleted / actionItemsCreated) * 100)
      : 0;

  return {
    totalThoughts: thoughtRows.length,
    categoryDistribution,
    actionItemsCreated,
    actionItemsCompleted,
    completionRate,
    mostProductiveDay,
  };
}

export const createReportService = (
  db: Pool,
  claudeClient: ReportClaudeClient
): ReportService => {
  return {
    async getWeeklyReports(userId: string): Promise<WeeklyReportsResponse> {
      const result = await db.query(
        `SELECT id, user_id, week_start, week_end, data, ai_insight, created_at
         FROM weekly_reports
         WHERE user_id = $1
         ORDER BY week_start DESC`,
        [userId]
      );

      const reports = result.rows.map(mapRow);
      return {
        latest: reports[0] ?? null,
        reports,
      };
    },

    async generateReportForUser(
      userId: string,
      weekStart: Date,
      weekEnd: Date
    ): Promise<WeeklyReport | null> {
      // Query thoughts for the week — only metadata, never raw content
      const thoughtsResult = await db.query(
        `SELECT category, created_at
         FROM thoughts
         WHERE user_id = $1
           AND created_at >= $2
           AND created_at < $3
           AND status != 'failed'`,
        [userId, weekStart, weekEnd]
      );

      // Not enough data — skip report generation (AC #1, AC constraint)
      if (thoughtsResult.rows.length < 5) {
        return null;
      }

      // Query action items created during the week
      const actionItemsResult = await db.query(
        `SELECT completed, created_at
         FROM action_items
         WHERE user_id = $1
           AND created_at >= $2
           AND created_at < $3
           AND deleted_at IS NULL`,
        [userId, weekStart, weekEnd]
      );

      const stats = aggregateWeeklyStats(thoughtsResult.rows, actionItemsResult.rows);

      // Generate AI insight via Claude Haiku (max 200 tokens — AC #8)
      let aiInsight: string | null = null;
      try {
        aiInsight = await claudeClient.generateInsight(stats);
      } catch (err) {
        // AI insight generation failure should not block report storage —
        // the aggregated data is still valuable without the AI narrative.
      }

      const weekStartStr = weekStart.toISOString().slice(0, 10);
      const weekEndStr = weekEnd.toISOString().slice(0, 10);

      // Upsert: if a report already exists for this user/week, overwrite it
      const insertResult = await db.query(
        `INSERT INTO weekly_reports (user_id, week_start, week_end, data, ai_insight)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (user_id, week_start)
         DO UPDATE SET data = EXCLUDED.data, ai_insight = EXCLUDED.ai_insight, created_at = NOW()
         RETURNING id, user_id, week_start, week_end, data, ai_insight, created_at`,
        [userId, weekStartStr, weekEndStr, JSON.stringify(stats), aiInsight]
      );

      return mapRow(insertResult.rows[0]);
    },
  };
};
