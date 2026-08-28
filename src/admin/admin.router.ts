import { Router, Request, Response, NextFunction } from 'express';
import { Pool } from 'pg';
import { z, ZodError } from 'zod';
import { AuthenticatedUser } from '../auth/types';

/**
 * WO-044: Admin Router — Audit Log Query Endpoint
 *
 * Provides GET /api/admin/audit-logs for authorized administrators.
 *
 * Access control rationale:
 *   The JWT payload carries tier (free/pro/enterprise) but not role (user/admin).
 *   Rather than change the token schema across multiple work orders, role is
 *   verified here with a single lightweight DB query.  This keeps the admin
 *   check co-located with the endpoint it protects and avoids coupling the
 *   JWT service to the role concept.
 */

interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
}

/**
 * Inline admin-role guard. Returns 401 when unauthenticated, 403 when the
 * authenticated user's role is not 'admin'.
 *
 * Extracted as a factory so unit tests can inject a mock Pool.
 */
function createRequireAdminMiddleware(db: Pool) {
  return async function requireAdmin(
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    if (!req.user) {
      res.status(401).json({ error: 'unauthorized' });
      return;
    }
    try {
      const result = await db.query<{ role: string }>(
        `SELECT role FROM users WHERE id = $1 AND deleted_at IS NULL`,
        [req.user.id],
      );
      if (!result.rows[0] || result.rows[0].role !== 'admin') {
        res.status(403).json({ error: 'forbidden' });
        return;
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

/** Zod schema for validated query parameters on the audit-log endpoint. */
const auditLogQuerySchema = z.object({
  /** Filter by user UUID */
  user_id: z.string().uuid().optional(),
  /** Filter by action name (e.g. 'login', 'delete', 'create') */
  action: z.string().min(1).max(50).optional(),
  /** ISO 8601 timestamp — return entries at or after this time */
  date_from: z.string().datetime({ offset: true }).optional(),
  /** ISO 8601 timestamp — return entries at or before this time */
  date_to: z.string().datetime({ offset: true }).optional(),
  /** 1-indexed page number (default 1) */
  page: z.coerce.number().int().min(1).default(1),
  /** Items per page (max 200, default 50) */
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

type AuditLogQuery = z.infer<typeof auditLogQuerySchema>;

/**
 * Factory returning the admin router with injected DB dependency.
 * Mount at the app level — routes are fully qualified (/api/admin/…).
 */
export function createAdminRouter(db: Pool): Router {
  const router = Router();
  const requireAdmin = createRequireAdminMiddleware(db);

  /**
   * GET /api/admin/audit-logs
   *
   * Returns paginated audit log entries with optional filters.
   *
   * Response shape:
   *   { logs: AuditLogEntry[], total: number, page: number, limit: number, totalPages: number }
   */
  router.get(
    '/api/admin/audit-logs',
    requireAdmin,
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      let params: AuditLogQuery;
      try {
        params = auditLogQuerySchema.parse(req.query);
      } catch (err) {
        if (err instanceof ZodError) {
          res.status(400).json({ error: 'validation_failed', details: err.issues });
          return;
        }
        throw err;
      }

      try {
        const conditions: string[] = [];
        const values: unknown[] = [];
        let idx = 1;

        if (params.user_id) {
          conditions.push(`user_id = $${idx++}`);
          values.push(params.user_id);
        }
        if (params.action) {
          conditions.push(`action = $${idx++}`);
          values.push(params.action);
        }
        if (params.date_from) {
          conditions.push(`timestamp >= $${idx++}`);
          values.push(params.date_from);
        }
        if (params.date_to) {
          conditions.push(`timestamp <= $${idx++}`);
          values.push(params.date_to);
        }

        const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

        // Count query for pagination metadata
        const countResult = await db.query<{ count: string }>(
          `SELECT COUNT(*) AS count FROM audit_log ${where}`,
          values,
        );
        const total = parseInt(countResult.rows[0].count, 10);

        const offset = (params.page - 1) * params.limit;
        const dataResult = await db.query(
          `SELECT
             id, user_id, entity_type, entity_id, action,
             ip_address, user_agent, correlation_id, timestamp
           FROM audit_log
           ${where}
           ORDER BY timestamp DESC
           LIMIT $${idx++} OFFSET $${idx}`,
          [...values, params.limit, offset],
        );

        res.json({
          logs: dataResult.rows,
          total,
          page: params.page,
          limit: params.limit,
          totalPages: Math.ceil(total / params.limit),
        });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
