import { Router, Response, NextFunction } from "express";
import { Pool } from "pg";
import { AuthenticatedRequest } from "../thoughts/capture.router";
import { unarchiveThoughtsForUser } from "../jobs/auto-archive";

export const createUsersRouter = (db: Pool): Router => {
  const router = Router();

  /**
   * GET /api/users/me
   * Returns the authenticated user's profile including the count of thoughts
   * that have been auto-archived under BR-3 retention policy.  The archivedCount
   * gives users visibility into how many thoughts were hidden and creates a
   * natural incentive to upgrade to Pro for unlimited retention.
   */
  router.get(
    "/me",
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const userId = req.user?.id;
        if (!userId) return res.status(401).json({ error: "Authentication required" });

        const [userResult, countResult] = await Promise.all([
          db.query(
            `SELECT id, email, display_name, tier, created_at
             FROM users
             WHERE id = $1 AND deleted_at IS NULL`,
            [userId]
          ),
          db.query(
            `SELECT COUNT(*)::int AS archived_count
             FROM thoughts
             WHERE user_id = $1
               AND status = 'archived'
               AND deleted_at IS NULL`,
            [userId]
          ),
        ]);

        if (!userResult.rows[0]) {
          return res.status(404).json({ error: "User not found" });
        }

        const user = userResult.rows[0];
        const archivedCount: number = countResult.rows[0]?.archived_count ?? 0;

        return res.json({
          id: user.id,
          email: user.email,
          display_name: user.display_name,
          tier: user.tier,
          created_at: user.created_at,
          archivedCount,
        });
      } catch (err) {
        return next(err);
      }
    }
  );

  /**
   * POST /api/users/me/upgrade
   * Upgrades the authenticated user from Free to Pro and immediately
   * unarchives all their previously archived thoughts (AC-5 of WO-040).
   * Restoring archived thoughts on upgrade ensures the user sees the
   * full value of their Pro subscription immediately.
   */
  router.post(
    "/me/upgrade",
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const userId = req.user?.id;
        if (!userId) return res.status(401).json({ error: "Authentication required" });

        const userResult = await db.query(
          `SELECT id, tier FROM users WHERE id = $1 AND deleted_at IS NULL`,
          [userId]
        );

        if (!userResult.rows[0]) {
          return res.status(404).json({ error: "User not found" });
        }

        const currentTier: string = userResult.rows[0].tier;
        const { targetTier } = req.body;

        if (!targetTier || !["pro", "enterprise"].includes(targetTier)) {
          return res
            .status(400)
            .json({ error: "targetTier must be 'pro' or 'enterprise'" });
        }

        if (currentTier === targetTier) {
          return res.status(200).json({ message: "Tier unchanged", tier: currentTier, unarchivedCount: 0 });
        }

        // Update the user's tier.
        const updateResult = await db.query(
          `UPDATE users SET tier = $1, updated_at = NOW()
           WHERE id = $2 AND deleted_at IS NULL
           RETURNING id, email, display_name, tier`,
          [targetTier, userId]
        );

        let unarchivedCount = 0;
        // Unarchive thoughts only when upgrading away from free tier.
        if (currentTier === "free") {
          unarchivedCount = await unarchiveThoughtsForUser(db, userId);
        }

        return res.json({
          ...updateResult.rows[0],
          unarchivedCount,
        });
      } catch (err) {
        return next(err);
      }
    }
  );

  return router;
};
