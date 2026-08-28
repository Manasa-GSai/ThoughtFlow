import { useRef, useCallback } from 'react';
import { analytics } from '@/lib/analytics';

/**
 * React hook for measuring elapsed time between two points and tracking
 * the duration as an analytics event.
 *
 * @example
 *   const { start, stop } = useTrackTiming('time_to_capture');
 *   // On "open capture screen":
 *   start();
 *   // On "thought saved":
 *   stop(); // → fires analytics event with duration_ms
 */
export function useTrackTiming(metricName: string) {
  const startedAt = useRef<number | null>(null);

  const start = useCallback(() => {
    startedAt.current = performance.now();
  }, []);

  const stop = useCallback(
    (additionalProperties?: Record<string, unknown>) => {
      if (startedAt.current === null) return;
      const durationMs = Math.round(performance.now() - startedAt.current);
      startedAt.current = null;
      analytics.track(metricName, { duration_ms: durationMs, ...additionalProperties });
    },
    [metricName],
  );

  return { start, stop };
}
