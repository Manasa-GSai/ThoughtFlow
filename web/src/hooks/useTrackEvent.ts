import { useCallback } from 'react';
import { analytics, type EventName } from '@/lib/analytics';

/**
 * React hook for tracking custom analytics events.
 *
 * Returns a stable `track` function that fires an event via AnalyticsService.
 * The function is memoised so it can safely be passed as a dependency or prop.
 *
 * @example
 *   const track = useTrackEvent();
 *   track('thought_captured', { source: 'voice' });
 */
export function useTrackEvent() {
  return useCallback((eventName: EventName | string, properties?: Record<string, unknown>) => {
    analytics.track(eventName, properties);
  }, []);
}
