import { Router, type Request, type Response, type NextFunction } from 'express';
import { Pool } from 'pg';
import { AuthenticatedRequest } from '../auth/middleware';

const PAGE_SIZE = 20;

export function createSearchRouter(db: Pool): Router {
  const router = Router();

  // GET /api/thoughts/search?q=<query>&cursor=<cursor>&limit=<n>
  router.get('/search', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = (req as AuthenticatedRequest).user.id;
      const q = (req.query.q as string | undefined)?.trim();

      if (!q) {
        return res.status(400).json({ error: 'query_required', message: 'q parameter is required' });
      }
      if (q.length > 500) {
        return res.status(400).json({ error: 'query_too_long' });
      }

      const limit = Math.min(parseInt(req.query.limit as string ?? String(PAGE_SIZE), 10), 100);
      const cursor = req.query.cursor as string | undefined;

      // Build tsquery safely by converting each word to a prefix match
      const tsQuery = q
        .split(/\s+/)
        .filter(Boolean)
        .map((word) => `${word.replace(/[^a-zA-Z0-9]/g, '')}:*`)
        .join(' & ');

      if (!tsQuery) {
        return res.json({ thoughts: [], nextCursor: null, total: 0 });
      }

      const params: (string | number)[] = [userId, tsQuery, limit + 1];
      let cursorClause = '';
      if (cursor) {
        params.push(cursor);
        cursorClause = `AND t.id < $${params.length}`;
      }

      const { rows } = await db.query(
        `SELECT
           t.id,
           t.raw_text,
           t.category,
           t.status,
           t.ai_confidence_score,
           t.created_at,
           t.updated_at,
           ts_rank(t.search_vector, to_tsquery('english', $2)) AS rank,
           ts_headline(
             'english',
             t.raw_text,
             to_tsquery('english', $2),
             'MaxWords=20, MinWords=5, StartSel=<mark>, StopSel=</mark>, MaxFragments=2'
           ) AS headline,
           COALESCE(
             json_agg(
               json_build_object('id', ai.id, 'task', ai.task, 'priority', ai.priority,
                                 'completed', ai.completed, 'due_date', ai.due_date)
             ) FILTER (WHERE ai.id IS NOT NULL AND ai.deleted_at IS NULL),
             '[]'
           ) AS action_items
         FROM thoughts t
         LEFT JOIN action_items ai ON ai.thought_id = t.id
         WHERE t.user_id = $1
           AND t.deleted_at IS NULL
           AND t.search_vector @@ to_tsquery('english', $2)
           ${cursorClause}
         GROUP BY t.id
         ORDER BY rank DESC, t.created_at DESC
         LIMIT $3`,
        params
      );

      const hasMore = rows.length > limit;
      const thoughts = hasMore ? rows.slice(0, limit) : rows;
      const nextCursor = hasMore ? thoughts[thoughts.length - 1].id : null;

      return res.json({
        thoughts: thoughts.map((r) => ({
          id: r.id,
          raw_text: r.raw_text,
          category: r.category,
          status: r.status,
          ai_confidence_score: r.ai_confidence_score,
          created_at: r.created_at,
          updated_at: r.updated_at,
          headline: r.headline,
          rank: parseFloat(r.rank),
          action_items: r.action_items,
        })),
        nextCursor,
        query: q,
      });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
