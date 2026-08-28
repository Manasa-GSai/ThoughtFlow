import { Router, Response, NextFunction } from "express";
import { Pool } from "pg";
import { AuthenticatedRequest } from "../thoughts/capture.router";
import { createReportService } from "./report.service";
import { ReportClaudeClient } from "./report-claude.client";

export const createReportsRouter = (db: Pool, claudeClient: ReportClaudeClient): Router => {
  const router = Router();
  const reportService = createReportService(db, claudeClient);

  /**
   * GET /api/reports/weekly
   * Returns the latest weekly report and full report history for the authenticated user.
   * Pro-tier only — Free users receive 403.
   */
  router.get("/weekly", async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const userId = req.user?.id;
      const userTier = req.user?.tier;

      if (!userId) {
        return res.status(401).json({ error: "Authentication required" });
      }

      if (userTier === "free") {
        return res.status(403).json({
          error:
            "Weekly insight reports are a Pro feature. Upgrade to Pro to access your weekly analysis.",
        });
      }

      const result = await reportService.getWeeklyReports(userId);
      return res.status(200).json(result);
    } catch (err) {
      return next(err);
    }
  });

  return router;
};
