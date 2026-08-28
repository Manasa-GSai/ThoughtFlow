/**
 * steady-state.js — Steady-state load scenario for ThoughtFlow API.
 *
 * Simulates 500 concurrent virtual users for 10 minutes, representing normal
 * daytime traffic from ~5,000 DAU making 15 captures per day (75K daily
 * requests). The request mix reflects observed usage patterns:
 *   - 35% thought list reads (GET /api/thoughts)
 *   - 30% thought capture (POST /api/thoughts/capture — text)
 *   - 20% action item reads (GET /api/action-items)
 *   - 15% filtered search (GET /api/thoughts?category=...)
 *
 * SLA thresholds validated:
 *   - Non-AI endpoints p95 < 200ms  (AC-3)
 *   - Search endpoint p95 < 500ms   (AC-6)
 *   - Error rate < 1%               (AC-7)
 *
 * Run:
 *   k6 run --out json=results/steady-state.json load-tests/k6/scenarios/steady-state.js
 *
 * Environment variables:
 *   BASE_URL        — Target API base URL  (default: http://localhost:3000)
 *   USER_POOL_SIZE  — Test user pool size  (default: 50)
 */

import http from 'k6/http';
import { check, group, sleep } from 'k6';
import { Trend, Rate } from 'k6/metrics';
import { htmlReport } from 'https://raw.githubusercontent.com/benc-uk/k6-reporter/main/dist/bundle.js';
import { textSummary } from 'https://jslib.k6.io/k6-summary/0.0.1/index.js';
import { seedTestData } from '../helpers/data-seed.js';
import { loginUser, authHeaders } from '../helpers/auth.js';

const BASE_URL = __ENV.BASE_URL || 'http://localhost:3000';

// ── Custom metrics ────────────────────────────────────────────────────────────
// Separate trends per endpoint category allow threshold targeting per SLA.
const thoughtsListDuration = new Trend('thoughts_list_duration', true);
const actionItemsDuration  = new Trend('action_items_duration', true);
const searchDuration       = new Trend('search_duration', true);
const captureDuration      = new Trend('capture_duration', true);
const errorRate            = new Rate('test_error_rate');

// ── k6 options ────────────────────────────────────────────────────────────────
export const options = {
  scenarios: {
    steady_state: {
      executor: 'constant-vus',
      vus: 500,
      duration: '10m',
      gracefulStop: '30s',
    },
  },

  thresholds: {
    // AC-3: Non-AI API response time p95 < 200ms
    'http_req_duration{type:non-ai}': ['p(95)<200'],
    // AC-6: Search endpoint p95 < 500ms (with 10K thoughts seeded)
    'http_req_duration{type:search}': ['p(95)<500'],
    // AC-7: Error rate < 1% under sustained load for 10 minutes
    'http_req_failed': ['rate<0.01'],
    test_error_rate: ['rate<0.01'],
    // Convenience thresholds for per-endpoint monitoring
    thoughts_list_duration: ['p(95)<200'],
    action_items_duration: ['p(95)<200'],
    search_duration: ['p(95)<500'],
  },

  // Emit a summary after the test for human review
  summaryTrendStats: ['avg', 'min', 'med', 'max', 'p(90)', 'p(95)', 'p(99)'],
};

// ── Setup: create test user pool ──────────────────────────────────────────────
export function setup() {
  return seedTestData();
}

// ── VU iteration ──────────────────────────────────────────────────────────────
export default function (data) {
  // Each VU picks a user from the pool deterministically so the pool is
  // distributed evenly across all virtual users.
  const user = data.users[__VU % data.users.length];

  // Refresh the access token at the start of each iteration so long-running
  // VUs do not hit 401s when the short-lived JWT expires.
  const token = loginUser(user.email, user.password);
  if (!token) {
    errorRate.add(1);
    return;
  }
  errorRate.add(0);

  const headers = authHeaders(token);

  // Weight the request mix to reflect real usage patterns.
  // Math.random() in k6 is seeded per-VU for reproducibility.
  const roll = Math.random();

  if (roll < 0.35) {
    // 35% — Thought list (paginated read, most common user action)
    group('thoughts_list', () => {
      const res = http.get(`${BASE_URL}/api/thoughts?limit=20`, {
        headers,
        tags: { type: 'non-ai', endpoint: 'thoughts-list' },
      });
      thoughtsListDuration.add(res.timings.duration);
      check(res, {
        'thoughts list status 200': (r) => r.status === 200,
        'thoughts list has data': (r) => Array.isArray(r.json('thoughts')),
      });
    });

  } else if (roll < 0.65) {
    // 30% — Text capture (write path, second most frequent action)
    group('thought_capture', () => {
      const sampleTexts = [
        'Quick note about the upcoming project deadline and dependencies',
        'Reminder to send the weekly status update to the team lead',
        'Follow up on the budget approval request from last week',
        'Schedule sync with the design team about the new mobile screens',
        'Order replacement parts for the standing desk before Friday',
      ];
      const text = sampleTexts[Math.floor(Math.random() * sampleTexts.length)];

      const res = http.post(
        `${BASE_URL}/api/thoughts/capture`,
        JSON.stringify({ text }),
        {
          headers,
          tags: { type: 'non-ai', endpoint: 'capture' },
        },
      );
      captureDuration.add(res.timings.duration);
      check(res, {
        'capture status 201': (r) => r.status === 201,
        'capture returns thought id': (r) => !!r.json('id'),
      });
    });

  } else if (roll < 0.85) {
    // 20% — Action items list (common dashboard widget)
    group('action_items', () => {
      const res = http.get(`${BASE_URL}/api/action-items?limit=20`, {
        headers,
        tags: { type: 'non-ai', endpoint: 'action-items' },
      });
      actionItemsDuration.add(res.timings.duration);
      check(res, {
        'action items status 200': (r) => r.status === 200,
      });
    });

  } else {
    // 15% — Category-filtered search (analytics / filter view)
    group('search', () => {
      const categories = ['work', 'family', 'errands', 'ideas', 'health', 'finance'];
      const category = categories[Math.floor(Math.random() * categories.length)];

      const res = http.get(`${BASE_URL}/api/thoughts?category=${category}&limit=20`, {
        headers,
        tags: { type: 'search', endpoint: 'thoughts-search' },
      });
      searchDuration.add(res.timings.duration);
      check(res, {
        'search status 200': (r) => r.status === 200,
      });
    });
  }

  // Simulate human think-time between actions (0.5–2s).
  // Keeps the test realistic; without pauses, 500 VUs would hammer the API
  // far beyond the 75K req/day target.
  sleep(Math.random() * 1.5 + 0.5);
}

// ── Report generation ─────────────────────────────────────────────────────────
export function handleSummary(data) {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  return {
    [`results/steady-state-${timestamp}.html`]: htmlReport(data),
    stdout: textSummary(data, { indent: '  ', enableColors: true }),
    [`results/steady-state-${timestamp}.json`]: JSON.stringify(data, null, 2),
  };
}
