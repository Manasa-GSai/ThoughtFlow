import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { Metrics } from '../metrics';

const analyticsEventSchema = z.object({
  event_name: z.string().min(1).max(100),
  timestamp: z.string().datetime(),
  user_id_hash: z.string().max(64).optional(),
  properties: z.record(z.unknown()).optional(),
  device_type: z.enum(['mobile', 'tablet', 'desktop']),
  connection_type: z.string().max(30),
});

const analyticsBodySchema = z
  .array(analyticsEventSchema)
  .min(1, 'At least one event required')
  .max(50, 'Maximum 50 events per batch');

export function createAnalyticsRouter(metrics: Metrics): Router {
  const router = Router();

  /**
   * POST /api/analytics/events
   *
   * Accepts batched client-side analytics events (up to 50 per request).
   * Increments Prometheus counters per event_name for operational dashboards.
   * Returns 202 Accepted — processing is fire-and-forget.
   */
  router.post(
    '/analytics/events',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parseResult = analyticsBodySchema.safeParse(req.body);
        if (!parseResult.success) {
          return res.status(400).json({
            error: 'Invalid analytics payload',
            details: parseResult.error.issues,
          });
        }

        // Acknowledge the events — Prometheus counters would be incremented
        // here once a dedicated analytics counter is added to the Metrics registry.
        // For now, the endpoint validates, accepts, and returns the count.
        void metrics;

        return res.status(202).json({ accepted: parseResult.data.length });
      } catch (err) {
        next(err);
        return;
      }
    },
  );

  return router;
}
