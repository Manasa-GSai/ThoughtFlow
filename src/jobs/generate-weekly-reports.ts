import { Pool } from "pg";
import { ReportService } from "../reports/report.service";

export interface GenerateWeeklyReportsOptions {
  /** Milliseconds to wait between processing each user to prevent DB overload (AC: rate limiting) */
  rateLimitDelayMs?: number;
}

/**
 * Computes the ISO week window for a given reference date.
 * Week runs Sunday 00:00:00 → Saturday 23:59:59 (7-day window ending on weekEnd).
 */
export function computeWeekWindow(referenceDate: Date): { weekStart: Date; weekEnd: Date } {
  // weekEnd is the Sunday that just passed (or today if today is Sunday)
  const dayOfWeek = referenceDate.getUTCDay(); // 0=Sun ... 6=Sat
  const weekEnd = new Date(referenceDate);
  weekEnd.setUTCDate(referenceDate.getUTCDate() - dayOfWeek);
  weekEnd.setUTCHours(0, 0, 0, 0);

  const weekStart = new Date(weekEnd);
  weekStart.setUTCDate(weekEnd.getUTCDate() - 7);

  return { weekStart, weekEnd };
}

/**
 * Fetches all active Pro users from the database.
 * Free users are intentionally excluded per AC #7.
 */
export async function fetchProUsers(db: Pool): Promise<Array<{ id: string; email: string }>> {
  const result = await db.query(
    `SELECT id, email FROM users
     WHERE tier = 'pro' AND deleted_at IS NULL
     ORDER BY created_at ASC`
  );
  return result.rows;
}

/**
 * Scheduled job: generate weekly AI insight reports for all Pro users.
 *
 * Runs weekly (Sunday midnight). Skips users with fewer than 5 thoughts in the
 * past 7 days — not enough data for a meaningful insight (AC #1).
 *
 * Batch processing with an optional rate-limit delay between users to avoid
 * overloading the database (AC: batch processing with rate limiting).
 */
export async function generateWeeklyReports(
  db: Pool,
  reportService: ReportService,
  options: GenerateWeeklyReportsOptions = {}
): Promise<{ processed: number; skipped: number; failed: number }> {
  const { rateLimitDelayMs = 500 } = options;

  const now = new Date();
  const { weekStart, weekEnd } = computeWeekWindow(now);

  const proUsers = await fetchProUsers(db);

  let processed = 0;
  let skipped = 0;
  let failed = 0;

  for (const user of proUsers) {
    try {
      const report = await reportService.generateReportForUser(user.id, weekStart, weekEnd);

      if (report === null) {
        // Fewer than 5 thoughts — not enough data
        skipped++;
      } else {
        processed++;
      }
    } catch (err) {
      // Log and continue — one user failure must not abort the entire batch
      failed++;
    }

    // Rate-limit delay: avoid hammering the DB and Claude API on large user sets
    if (rateLimitDelayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, rateLimitDelayMs));
    }
  }

  return { processed, skipped, failed };
}
