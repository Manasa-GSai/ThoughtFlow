import { Router, Request, Response, NextFunction } from 'express';
import type { Pool } from 'pg';
import { z } from 'zod';
import { buildUserExport, toCSV } from './export.service';
import type { AuthenticatedUser } from '../auth/types';

type AuthedRequest = Request & { user?: AuthenticatedUser };

const exportQuerySchema = z.object({
  format: z.enum(['json', 'csv']).default('json'),
});

/**
 * Creates the user router with:
 *   GET /api/user/profile  – basic profile info
 *   GET /api/user/export   – full GDPR data export as JSON or CSV
 *
 * `requireAuth` middleware must be applied before mounting this router.
 * `db` may be null when running without Postgres (returns 503).
 */
export function createUserRouter(db: Pool | null): Router {
  const router = Router();

  router.get('/user/profile', async (req: Request, res: Response, next: NextFunction) => {
    if (!db) {
      return res.status(503).json({ error: 'Database not available' });
    }
    try {
      const userId = (req as AuthedRequest).user?.id;
      if (!userId) return res.status(401).json({ error: 'Unauthorized' });

      const { rows } = await db.query(
        `SELECT u.id, u.email, u.display_name, u.tier, u.created_at,
                COUNT(DISTINCT t.id)::int AS thought_count,
                COUNT(DISTINCT ai.id)::int AS action_item_count
         FROM users u
         LEFT JOIN thoughts t ON t.user_id = u.id AND t.deleted_at IS NULL
         LEFT JOIN action_items ai ON ai.thought_id = t.id AND ai.deleted_at IS NULL
         WHERE u.id = $1 AND u.deleted_at IS NULL
         GROUP BY u.id`,
        [userId],
      );

      if (!rows[0]) return res.status(404).json({ error: 'User not found' });

      const u = rows[0];
      return res.json({
        id: u.id,
        email: u.email,
        display_name: u.display_name,
        tier: u.tier,
        created_at: u.created_at,
        stats: {
          thought_count: u.thought_count,
          action_item_count: u.action_item_count,
        },
      });
    } catch (err) {
      next(err);
      return;
    }
  });

  router.get('/user/export', async (req: Request, res: Response, next: NextFunction) => {
    if (!db) {
      return res.status(503).json({ error: 'Database not available — export requires Postgres' });
    }
    try {
      const userId = (req as AuthedRequest).user?.id;
      if (!userId) return res.status(401).json({ error: 'Unauthorized' });

      const parseResult = exportQuerySchema.safeParse(req.query);
      if (!parseResult.success) {
        return res.status(400).json({
          error: 'Invalid query parameters',
          details: parseResult.error.issues,
        });
      }

      const { format } = parseResult.data;
      const exportData = await buildUserExport(db, userId);

      if (format === 'csv') {
        const csv = toCSV(exportData);
        const filename = `thoughtflow-export-${new Date().toISOString().slice(0, 10)}.csv`;
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        return res.send(csv);
      }

      const filename = `thoughtflow-export-${new Date().toISOString().slice(0, 10)}.json`;
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      return res.json(exportData);
    } catch (err) {
      next(err);
      return;
    }
  });

  return router;
}
