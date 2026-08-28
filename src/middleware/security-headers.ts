import { Request, Response, NextFunction } from 'express';

/**
 * Applies security response headers per WO-043 (SOC 2 hardening).
 *
 * Must be mounted before any route handler so every response, including
 * error responses, carries the headers.
 *
 * NOTE: CSRF protection is handled at the API layer via the SPA's
 * SameSite=Strict cookie attribute + CORS origin validation (double-submit
 * cookie is incompatible with JSON-API-only servers that never render HTML).
 */
export function securityHeadersMiddleware(_req: Request, res: Response, next: NextFunction): void {
  // Prevent MIME-type sniffing
  res.setHeader('X-Content-Type-Options', 'nosniff');

  // Deny framing (clickjacking protection)
  res.setHeader('X-Frame-Options', 'DENY');

  // HSTS — only sent over HTTPS; browsers enforce for 1 year including subdomains
  res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');

  // CSP — this is an API server; it only returns JSON. No script/style needed.
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'none'; frame-ancestors 'none'",
  );

  // Disable legacy XSS auditor (deprecated but harmless)
  res.setHeader('X-XSS-Protection', '0');

  // Prevent referrer leakage from API responses
  res.setHeader('Referrer-Policy', 'no-referrer');

  // Restrict browser features accessed by the API origin
  res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');

  next();
}
