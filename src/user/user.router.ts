/**
 * User GDPR endpoints (WO-036):
 *   GET  /api/user/export            — download all user data as a ZIP
 *   DELETE /api/user/data            — initiate 30-day deletion grace period
 *   POST /api/user/data/cancel-deletion — cancel a pending deletion request
 *
 * All routes require authentication via req.user (set by requireAuth middleware).
 */
import { Router, Response, NextFunction } from "express";
import { Pool } from "pg";
import { AuthenticatedRequest } from "../thoughts/capture.router";
import { createExportService } from "./export.service";
import {
  createDeletionService,
  DeletionAlreadyRequestedError,
  NoDeletionPendingError,
  UserNotFoundError,
} from "./deletion.service";

export const createUserRouter = (db: Pool): Router => {
  const router = Router();
  const exportService = createExportService({ db });
  const deletionService = createDeletionService({ db });

  // -----------------------------------------------------------------------
  // GET /api/user/export
  // Returns a ZIP file containing JSON + CSV of all user data.
  // -----------------------------------------------------------------------
  router.get(
    "/export",
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const userId = req.user?.id;
        if (!userId) {
          return res.status(401).json({ error: "Authentication required" });
        }

        const ipAddress = req.ip ?? undefined;
        const { zipBuffer, filename } = await exportService.exportUserData(
          userId,
          ipAddress
        );

        res.setHeader("Content-Type", "application/zip");
        res.setHeader(
          "Content-Disposition",
          `attachment; filename="${filename}"`
        );
        res.setHeader("Content-Length", zipBuffer.length);
        return res.end(zipBuffer);
      } catch (err) {
        return next(err);
      }
    }
  );

  // -----------------------------------------------------------------------
  // DELETE /api/user/data
  // Initiates the 30-day grace period before hard deletion.
  // The user's account is immediately deactivated.
  // -----------------------------------------------------------------------
  router.delete(
    "/data",
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const userId = req.user?.id;
        if (!userId) {
          return res.status(401).json({ error: "Authentication required" });
        }

        const ipAddress = req.ip ?? undefined;
        const status = await deletionService.requestDeletion(userId, ipAddress);

        return res.status(202).json({
          message:
            "Your account has been scheduled for deletion. " +
            "Your data will be permanently deleted after the 30-day grace period. " +
            "You can cancel this request within the grace period.",
          deletionScheduledAt: status.deletionScheduledAt,
          gracePeriodDays: 30,
        });
      } catch (err) {
        if (err instanceof DeletionAlreadyRequestedError) {
          return res.status(409).json({ error: err.message });
        }
        if (err instanceof UserNotFoundError) {
          return res.status(404).json({ error: err.message });
        }
        return next(err);
      }
    }
  );

  // -----------------------------------------------------------------------
  // POST /api/user/data/cancel-deletion
  // Cancels a pending deletion request during the grace period.
  // -----------------------------------------------------------------------
  router.post(
    "/data/cancel-deletion",
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const userId = req.user?.id;
        if (!userId) {
          return res.status(401).json({ error: "Authentication required" });
        }

        const ipAddress = req.ip ?? undefined;
        await deletionService.cancelDeletion(userId, ipAddress);

        return res.status(200).json({
          message: "Your deletion request has been cancelled. Your account is now active.",
        });
      } catch (err) {
        if (err instanceof NoDeletionPendingError) {
          return res.status(409).json({ error: err.message });
        }
        if (err instanceof UserNotFoundError) {
          return res.status(404).json({ error: err.message });
        }
        return next(err);
      }
    }
  );

  return router;
};
