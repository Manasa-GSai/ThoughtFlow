import { Router, type Request, type Response, type NextFunction } from 'express';
import { Pool } from 'pg';
import { z } from 'zod';
import { AuthenticatedRequest } from '../auth/middleware';

const UpdateProfileSchema = z.object({
  display_name: z.string().min(1).max(100).trim().optional(),
});

export function createProfileRouter(db: Pool): Router {
  const router = Router();

  // GET /api/user/profile
  router.get('/profile', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = (req as AuthenticatedRequest).user.id;

      const { rows } = await db.query(
        `SELECT
           u.id,
           u.email,
           u.display_name,
           u.tier,
           u.created_at,
           COUNT(DISTINCT t.id) FILTER (WHERE t.deleted_at IS NULL) AS thought_count,
           COUNT(DISTINCT ai.id) FILTER (WHERE ai.deleted_at IS NULL) AS action_item_count
         FROM users u
         LEFT JOIN thoughts t ON t.user_id = u.id
         LEFT JOIN action_items ai ON ai.thought_id = t.id
         WHERE u.id = $1 AND u.deleted_at IS NULL
         GROUP BY u.id`,
        [userId]
      );

      if (!rows[0]) return res.status(404).json({ error: 'user_not_found' });

      const user = rows[0];
      return res.json({
        id: user.id,
        email: user.email,
        display_name: user.display_name,
        tier: user.tier,
        created_at: user.created_at,
        stats: {
          thought_count: parseInt(user.thought_count ?? '0', 10),
          action_item_count: parseInt(user.action_item_count ?? '0', 10),
        },
      });
    } catch (err) {
      return next(err);
    }
  });

  // PUT /api/user/profile
  router.put('/profile', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = (req as AuthenticatedRequest).user.id;
      const parsed = UpdateProfileSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'validation_error', details: parsed.error.flatten() });
      }

      const { display_name } = parsed.data;
      if (!display_name) {
        return res.status(400).json({ error: 'nothing_to_update' });
      }

      const { rows } = await db.query(
        `UPDATE users
         SET display_name = $1, updated_at = NOW()
         WHERE id = $2 AND deleted_at IS NULL
         RETURNING id, email, display_name, tier, created_at`,
        [display_name, userId]
      );

      if (!rows[0]) return res.status(404).json({ error: 'user_not_found' });

      return res.json(rows[0]);
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
