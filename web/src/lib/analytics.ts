/**
 * WO-046: Client-Side Analytics and Web Vitals Instrumentation
 *
 * AnalyticsService singleton: queues events in memory, batches them every
 * 30 seconds, sends via POST /api/analytics/events, and uses
 * navigator.sendBeacon on page unload to prevent data loss.
 *
 * Web Vitals (LCP, FID/INP, CLS) measured via PerformanceObserver so we
 * avoid adding the `web-vitals` npm package as a hard dependency.
 */

export type EventName =
  | 'thought_captured'
  | 'thought_categorized'
  | 'action_item_completed'
  | 'search_performed'
  | 'dashboard_viewed'
  | 'web_vital';

export interface AnalyticsEvent {
  event_name: EventName | string;
  timestamp: string;
  user_id_hash?: string;
  properties?: Record<string, unknown>;
  device_type: 'mobile' | 'tablet' | 'desktop';
  connection_type: string;
}

const BATCH_INTERVAL_MS = 30_000;
const MAX_BATCH_SIZE = 50;
const ANALYTICS_ENDPOINT = '/api/analytics/events';

/** Simple djb2 hash for anonymising user IDs — never stores real IDs. */
function hashUserId(userId: string): string {
  let h = 5381;
  for (let i = 0; i < userId.length; i++) {
    h = ((h << 5) + h) ^ userId.charCodeAt(i);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

function detectDeviceType(): 'mobile' | 'tablet' | 'desktop' {
  const ua = navigator.userAgent;
  if (/Mobi|Android/i.test(ua)) return 'mobile';
  if (/Tablet|iPad/i.test(ua)) return 'tablet';
  return 'desktop';
}

function detectConnectionType(): string {
  const conn = (navigator as Navigator & { connection?: { effectiveType?: string } }).connection;
  return conn?.effectiveType ?? 'unknown';
}

class AnalyticsService {
  private queue: AnalyticsEvent[] = [];
  private flushTimer: ReturnType<typeof setInterval> | null = null;
  private userId: string | null = null;

  init(userId?: string) {
    this.userId = userId ?? null;

    // Start flush interval
    if (this.flushTimer === null) {
      this.flushTimer = setInterval(() => this.flush(), BATCH_INTERVAL_MS);
    }

    // Flush on page unload using sendBeacon
    window.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') this.flush(true);
    });
    window.addEventListener('pagehide', () => this.flush(true));

    // Start Web Vitals observation
    this.observeWebVitals();
  }

  track(eventName: EventName | string, properties?: Record<string, unknown>) {
    const event: AnalyticsEvent = {
      event_name: eventName,
      timestamp: new Date().toISOString(),
      user_id_hash: this.userId ? hashUserId(this.userId) : undefined,
      properties,
      device_type: detectDeviceType(),
      connection_type: detectConnectionType(),
    };

    this.queue.push(event);

    if (this.queue.length >= MAX_BATCH_SIZE) {
      this.flush();
    }
  }

  flush(useBeacon = false) {
    if (this.queue.length === 0) return;

    const batch = this.queue.splice(0, MAX_BATCH_SIZE);
    const body = JSON.stringify(batch);

    if (useBeacon && 'sendBeacon' in navigator) {
      navigator.sendBeacon(
        ANALYTICS_ENDPOINT,
        new Blob([body], { type: 'application/json' }),
      );
    } else {
      fetch(ANALYTICS_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        // keepalive ensures the request completes even if the page is closing
        keepalive: true,
      }).catch(() => {
        // Offline or server error — silently discard to avoid noise
      });
    }
  }

  private observeWebVitals() {
    if (typeof PerformanceObserver === 'undefined') return;

    // LCP — Largest Contentful Paint
    try {
      const lcpObserver = new PerformanceObserver((list) => {
        const entries = list.getEntries();
        const lastEntry = entries[entries.length - 1];
        this.track('web_vital', { name: 'LCP', value: lastEntry.startTime, unit: 'ms' });
      });
      lcpObserver.observe({ type: 'largest-contentful-paint', buffered: true });
    } catch {
      // Not supported in all environments
    }

    // CLS — Cumulative Layout Shift
    try {
      let clsValue = 0;
      const clsObserver = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          const le = entry as PerformanceEntry & { hadRecentInput?: boolean; value?: number };
          if (!le.hadRecentInput) clsValue += le.value ?? 0;
        }
        this.track('web_vital', { name: 'CLS', value: clsValue });
      });
      clsObserver.observe({ type: 'layout-shift', buffered: true });
    } catch {
      // Not supported in all environments
    }

    // FID / INP — First Input Delay / Interaction to Next Paint
    try {
      const fidObserver = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          const pe = entry as PerformanceEntry & { processingStart?: number };
          const duration = pe.processingStart !== undefined
            ? pe.processingStart - entry.startTime
            : entry.duration;
          this.track('web_vital', { name: 'FID', value: duration, unit: 'ms' });
        }
      });
      fidObserver.observe({ type: 'first-input', buffered: true });
    } catch {
      // Not supported in all environments
    }
  }

  destroy() {
    if (this.flushTimer !== null) {
      clearInterval(this.flushTimer);
      this.flushTimer = null;
    }
  }
}

export const analytics = new AnalyticsService();
