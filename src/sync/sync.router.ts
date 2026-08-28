import { Router, Response, NextFunction } from 'express';
import { Pool } from 'pg';
import { z } from 'zod';
import { AuthenticatedRequest } from '../thoughts/capture.router';
import {
  getSyncChanges,
  pushSyncChanges,
  MAX_PUSH_CHANGES,
} from './sync.service';

const sinceSchema = z.string().datetime({ message: 'since must be an ISO 8601 datetime' });

const syncChangeSchema = z.object({
  id: z.string().uuid('id must be a UUID'),
  type: z.enum(['thought', 'action_item']),
  data: z.record(z.unknown()),
  localTimestamp: z.string().datetime('localTimestamp must be an ISO 8601 datetime'),
});

const pushBodySchema = z
  .array(syncChangeSchema)
  .min(1, 'At least one change is required')
  .max(MAX_PUSH_CHANGES, `Maximum ${MAX_PUSH_CHANGES} changes per push`);

export function createSyncRouter(db: Pool): Router {
  const router = Router();

  /**
   * GET /api/sync/changes?since=<ISO8601>
   *
   * Returns all thoughts and action_items modified after `since` for the
   * authenticated user. Pro/Enterprise tier only (validated by requireAuth
   * middleware + sync_enabled check on the user row).
   *
   * AC: GET /api/sync/changes?since=<timestamp> returns all thoughts and
   * action items modified after the given timestamp for the authenticated user.
   */
  router.get(
    '/changes',
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const userId = req.user?.id;
        if (!userId) return res.status(401).json({ error: 'Authentication required' });

        const sinceParam = req.query.since as string | undefined;
        if (!sinceParam) {
          return res.status(400).json({ error: 'Missing required query param: since' });
        }

        const parseResult = sinceSchema.safeParse(sinceParam);
        if (!parseResult.success) {
          return res.status(400).json({
            error: 'Invalid since parameter',
            details: parseResult.error.issues,
          });
        }

        const sinceDate = new Date(parseResult.data);
        const changes = await getSyncChanges(db, userId, sinceDate);

        return res.json({ changes, count: changes.length, since: sinceParam });
      } catch (err) {
        next(err);
      }
    },
  );

  /**
   * POST /api/sync/push
   *
   * Accepts an array of local changes and applies them with last-write-wins
   * conflict resolution. Returns { applied, conflicts } lists.
   *
   * Conflict rule: if server's updated_at > change.localTimestamp → server wins.
   * Max 100 changes per request to prevent timeout.
   */
  router.post(
    '/push',
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const userId = req.user?.id;
        if (!userId) return res.status(401).json({ error: 'Authentication required' });

        const parseResult = pushBodySchema.safeParse(req.body);
        if (!parseResult.success) {
          return res.status(400).json({
            error: 'Invalid request body',
            details: parseResult.error.issues,
          });
        }

        const result = await pushSyncChanges(db, userId, parseResult.data);

        return res.json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
