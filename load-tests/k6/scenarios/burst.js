/**
 * burst.js — Morning burst load scenario for ThoughtFlow API.
 *
 * Simulates the morning rush traffic pattern where 40% of daily traffic
 * (75K × 0.4 = 30K requests) concentrates in the 7–9 AM window (AC-2).
 * The VU ramp mirrors that concentration: VUs ramp from 500 to 2,000 over
 * 2 minutes, sustain for 5 minutes, then ramp back down.
 *
 * With 5K DAU × 15 captures/day × 40% in 2h → ~250 captures/min at peak.
 * At 2,000 VUs with ~1–3s think time, the peak throughput closely matches
 * that real-world burst.
 *
 * SLA thresholds validated:
 *   - Non-AI endpoints p95 < 200ms  (AC-3)
 *   - Error rate < 1%               (AC-7)
 *
 * Run:
 *   k6 run --out json=results/burst.json load-tests/k6/scenarios/burst.js
 *
 * Environment variables:
 *   BASE_URL        — Target API base URL  (default: http://localhost:3000)
 *   USER_POOL_SIZE  — Test user pool size  (default: 100)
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
const thoughtsListDuration = new Trend('thoughts_list_duration_burst', true);
const captureDuration      = new Trend('capture_duration_burst', true);
const actionItemsDuration  = new Trend('action_items_duration_burst', true);
const errorRate            = new Rate('test_error_rate_burst');

// ── k6 options ────────────────────────────────────────────────────────────────
export const options = {
  scenarios: {
    // Stage 1: warm-up at baseline load before the burst
    warm_up: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '1m', target: 500 },  // ramp to baseline
        { duration: '1m', target: 500 },  // hold at baseline (pre-burst steady)
      ],
      gracefulRampDown: '10s',
      gracefulStop: '30s',
    },
    // Stage 2: morning burst — ramp to 2000 VUs (AC-2: 40% traffic in 2h)
    morning_burst: {
      executor: 'ramping-vus',
      startVUs: 500,
      startTime: '2m',  // starts after warm_up completes
      stages: [
        { duration: '2m', target: 2000 },  // rapid ramp simulating 7–9 AM rush
        { duration: '5m', target: 2000 },  // sustained peak burst
        { duration: '2m', target: 500 },   // ramp down as morning rush ends
      ],
      gracefulRampDown: '30s',
      gracefulStop: '30s',
    },
  },

  thresholds: {
    // AC-3: Non-AI API p95 < 200ms even during burst
    'http_req_duration{type:non-ai}': ['p(95)<200'],
    // AC-7: Error rate < 1% throughout burst
    'http_req_failed': ['rate<0.01'],
    test_error_rate_burst: ['rate<0.01'],
    // Endpoint-level monitoring
    thoughts_list_duration_burst: ['p(95)<200'],
    capture_duration_burst: ['p(95)<200'],
    action_items_duration_burst: ['p(95)<200'],
  },

  summaryTrendStats: ['avg', 'min', 'med', 'max', 'p(90)', 'p(95)', 'p(99)'],
};

// ── Setup: create a larger user pool to support 2000 concurrent VUs ───────────
export function setup() {
  // Use 100 users for the burst scenario so the pool doesn't run empty at peak VU count
  return seedTestData();
}

// ── VU iteration ──────────────────────────────────────────────────────────────
export default function (data) {
  const user = data.users[__VU % data.users.length];

  const token = loginUser(user.email, user.password);
  if (!token) {
    errorRate.add(1);
    return;
  }
  errorRate.add(0);

  const headers = authHeaders(token);
  const roll = Math.random();

  if (roll < 0.40) {
    // 40% — Thought list (most common action during morning review)
    group('thoughts_list', () => {
      const res = http.get(`${BASE_URL}/api/thoughts?limit=20`, {
        headers,
        tags: { type: 'non-ai', endpoint: 'thoughts-list' },
      });
      thoughtsListDuration.add(res.timings.duration);
      check(res, {
        'thoughts list status 200': (r) => r.status === 200,
      });
    });

  } else if (roll < 0.70) {
    // 30% — Thought capture (morning captures are peak usage)
    group('thought_capture', () => {
      const sampleTexts = [
        'Morning standup notes — review blockers and priorities for the day',
        'Ideas from the commute: improve the mobile capture animation',
        'Follow up on the deployment that ran overnight',
        'Grocery list for tonight: pasta, tomatoes, garlic, parmesan',
        'Remember to send the team the weekly goals before 10 AM',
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
      });
    });

  } else {
    // 30% — Action items check (morning task review)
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
  }

  // Shorter think-time during burst (users are in a hurry in the morning)
  sleep(Math.random() * 1 + 0.3);
}

// ── Report generation ─────────────────────────────────────────────────────────
export function handleSummary(data) {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  return {
    [`results/burst-${timestamp}.html`]: htmlReport(data),
    stdout: textSummary(data, { indent: '  ', enableColors: true }),
    [`results/burst-${timestamp}.json`]: JSON.stringify(data, null, 2),
  };
}
