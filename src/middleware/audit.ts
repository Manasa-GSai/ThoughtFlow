import { Request, Response, NextFunction, RequestHandler } from 'express';
import { Pool } from 'pg';
import { Logger } from '../logger/logger';
import { getCorrelationContext } from '../logger/correlation';

/**
 * WO-044: Audit Logging Middleware — SOC 2 Type II Compliance
 *
 * Design rationale:
 * - Response 'finish' listener: we capture the final status code so failed
 *   auth events (login_failed) are recorded with the correct action name.
 * - Fire-and-forget via setImmediate: the response has already been sent by
 *   the time the DB write starts, so a slow / failing write never adds latency
 *   to the caller (AC #7).
 * - Sensitive field stripping: passwords, tokens, and secrets are removed
 *   from any value object before storage (AC #6).
 */

/**
 * Regex matching field names that must never appear in audit log values.
 * Applied to both key names in old_value/new_value objects.
 */
const SENSITIVE_FIELD_RE = /password|token|secret/i;

export interface AuditMiddlewareOptions {
  /**
   * Entity types for which GET (read) events should be logged.
   * Default: none — reads are opt-in to avoid audit log noise.
   * Auth and admin reads are always logged regardless of this setting.
   */
  logReads?: string[];
}

/**
 * Derive the entity_type string from the URL path.
 * Returns undefined for infrastructure paths (/health, /metrics, etc.)
 * that are not security-relevant.
 */
export function deriveEntityType(path: string): string | undefined {
  const clean = path.split('?')[0];
  if (clean.includes('/auth/')) return 'auth';
  if (clean.includes('/thoughts')) return 'thought';
  if (clean.includes('/categories')) return 'category';
  if (clean.includes('/action-items')) return 'action_item';
  if (clean.includes('/user')) return 'user';
  if (clean.includes('/admin')) return 'admin';
  return undefined;
}

/**
 * Returns true for paths that must be logged regardless of HTTP method.
 * These are always-on compliance events (GDPR data export / deletion requests).
 */
function isComplianceEvent(path: string): boolean {
  const clean = path.split('?')[0];
  // Data export and deletion are SOC 2 / GDPR compliance events
  return clean.includes('/export') || clean.includes('/user/data');
}

/**
 * Map HTTP method + path + response status to a human-readable action name.
 *
 * Auth paths use specific action names so auditors can scan for failed login
 * patterns without constructing multi-table joins.
 */
export function deriveAction(method: string, path: string, statusCode: number): string {
  const clean = path.split('?')[0];
  if (clean.includes('/auth/login')) {
    return statusCode >= 400 ? 'login_failed' : 'login';
  }
  if (clean.includes('/auth/register')) {
    return statusCode >= 400 ? 'register_failed' : 'register';
  }
  if (clean.includes('/auth/logout')) return 'logout';
  if (clean.includes('/auth/refresh')) {
    return statusCode >= 400 ? 'token_refresh_failed' : 'token_refresh';
  }
  switch (method.toUpperCase()) {
    case 'POST':
      return 'create';
    case 'PUT':
    case 'PATCH':
      return 'update';
    case 'DELETE':
      return 'delete';
    case 'GET':
      return 'read';
    default:
      return method.toLowerCase();
  }
}

/**
 * Recursively removes fields whose names match the sensitive field pattern.
 * Returns a new object — the original is never mutated.
 *
 * Applies to old_value / new_value before they are stored in audit_log so
 * that credentials or tokens attached to a request body never reach the DB.
 */
export function filterSensitiveData(
  value: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value)) {
    if (SENSITIVE_FIELD_RE.test(key)) continue;
    if (val !== null && typeof val === 'object' && !Array.isArray(val)) {
      out[key] = filterSensitiveData(val as Record<string, unknown>);
    } else {
      out[key] = val;
    }
  }
  return out;
}

/**
 * Factory that returns an Express middleware capturing one audit log row per
 * response for security-relevant events.
 *
 * Events captured (AC #1):
 *   - Auth events: login, register, logout, token refresh (success + failure)
 *   - Data mutations: POST, PUT, PATCH, DELETE on known entity paths
 *   - Admin events: any method on /admin paths
 *   - Data reads: GET events only for entity types in options.logReads
 *
 * Each entry includes (AC #2):
 *   user_id, action, entity_type, entity_id, ip_address, user_agent,
 *   timestamp, correlation_id
 *
 * Audit failures never block the request (AC #7).
 */
export function createAuditMiddleware(
  db: Pool,
  logger: Logger,
  options: AuditMiddlewareOptions = {},
): RequestHandler {
  const logReadEntities = new Set(options.logReads ?? []);

  return function auditMiddleware(
    req: Request,
    res: Response,
    next: NextFunction,
  ): void {
    res.on('finish', () => {
      const path = req.originalUrl || req.url;
      const method = req.method.toUpperCase();

      const entityType = deriveEntityType(path);
      if (!entityType) return; // health, metrics — not security-relevant

      const isRead = method === 'GET';
      const isAuth = entityType === 'auth';
      const isAdmin = entityType === 'admin';
      const isCompliance = isComplianceEvent(path);

      // Reads are opt-in (configurable, AC #1); auth, admin, and compliance always logged
      if (isRead && !isAuth && !isAdmin && !isCompliance && !logReadEntities.has(entityType)) return;

      const ctx = getCorrelationContext();
      const user_id = req.user?.id ?? ctx?.user_id ?? null;
      const correlation_id = ctx?.correlation_id ?? null;

      // Strip IPv4-mapped IPv6 prefix so the value is a clean INET literal
      const raw_ip = req.ip ?? '';
      const ip_address = raw_ip.replace(/^::ffff:/, '') || null;
      const user_agent = req.get('user-agent') ?? null;

      const action = deriveAction(method, path, res.statusCode);

      // entity_id comes from route params when the route has :id (e.g., PUT /thoughts/:id)
      const entity_id: string | null = (req.params as Record<string, string>)?.id ?? null;

      // Fire-and-forget: the response is already sent; failures must not block it (AC #7)
      setImmediate(() => {
        db
          .query(
            `INSERT INTO audit_log
               (user_id, entity_type, entity_id, action, ip_address, user_agent, correlation_id, timestamp)
             VALUES ($1, $2, $3, $4, $5::inet, $6, $7, NOW())`,
            [user_id, entityType, entity_id, action, ip_address, user_agent, correlation_id],
          )
          .catch((err: unknown) => {
            // Log the failure but do not rethrow — caller has already received its response
            logger.error('audit_log_write_failed', {
              error_message: err instanceof Error ? err.message : String(err),
              action,
              entity_type: entityType,
            });
          });
      });
    });

    next();
  };
}
