/**
 * soak.js — Soak (stability) load scenario for ThoughtFlow API.
 *
 * Runs 1,000 VUs for 30 minutes to detect memory leaks, connection pool
 * exhaustion, and gradual performance degradation that only manifest over
 * sustained load. Tests the full AI pipeline (transcription + categorization)
 * in addition to CRUD endpoints.
 *
 * Endpoint coverage:
 *   - POST /api/auth/login              (auth flow, type:non-ai)
 *   - POST /api/thoughts/capture        (text + audio via mock servers)
 *   - POST /api/thoughts/:id/categorize (AI path, type:categorization)
 *   - GET  /api/thoughts                (paginated list, type:non-ai)
 *   - GET  /api/action-items            (type:non-ai)
 *   - GET  /api/health                  (liveness check, type:non-ai)
 *
 * SLA thresholds validated:
 *   - Non-AI p95 < 200ms               (AC-3)
 *   - Transcription p95 < 10s          (AC-4) — requires mock Whisper server
 *   - Categorization p95 < 1s          (AC-5) — requires mock Claude server
 *   - Error rate < 1%                  (AC-7)
 *
 * Prerequisites:
 *   1. Start mock servers:  ./load-tests/mock-server/start-mocks.sh
 *   2. Start API with env:  WHISPER_API_URL=http://localhost:8081/v1/audio/transcriptions \
 *                           CLAUDE_API_URL=http://localhost:8082/v1/messages \
 *                           OPENAI_API_KEY=mock \
 *                           ANTHROPIC_API_KEY=mock
 *   3. Seed search data:    psql $DATABASE_URL -f load-tests/scripts/seed-database.sql
 *
 * Run:
 *   k6 run --out json=results/soak.json load-tests/k6/scenarios/soak.js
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
// Separate trends per SLA category allow targeted threshold enforcement.
const transcriptionDuration  = new Trend('transcription_duration', true);
const categorizationDuration = new Trend('categorization_duration', true);
const thoughtsListDuration   = new Trend('thoughts_list_duration_soak', true);
const searchDuration         = new Trend('search_duration_soak', true);
const errorRate              = new Rate('test_error_rate_soak');

// ── k6 options ────────────────────────────────────────────────────────────────
export const options = {
  scenarios: {
    soak: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '2m',  target: 1000 }, // ramp up (2m to avoid cold-start spikes)
        { duration: '26m', target: 1000 }, // hold at 1000 VUs for 26 minutes
        { duration: '2m',  target: 0 },    // ramp down
      ],
      gracefulRampDown: '30s',
      gracefulStop: '60s',
    },
  },

  thresholds: {
    // AC-3: Non-AI endpoints p95 < 200ms
    'http_req_duration{type:non-ai}': ['p(95)<200'],
    // AC-4: Transcription p95 < 10s (mocked Whisper with 3–8s simulated latency)
    'http_req_duration{type:transcription}': ['p(95)<10000'],
    // AC-5: Categorization p95 < 1s (mocked Claude with 200–500ms simulated latency)
    'http_req_duration{type:categorization}': ['p(95)<1000'],
    // AC-6: Search p95 < 500ms (with 10K thoughts seeded via SQL script)
    'http_req_duration{type:search}': ['p(95)<500'],
    // AC-7: Error rate < 1%
    'http_req_failed': ['rate<0.01'],
    test_error_rate_soak: ['rate<0.01'],
    // Custom metric thresholds for per-endpoint reporting
    transcription_duration: ['p(95)<10000'],
    categorization_duration: ['p(95)<1000'],
    thoughts_list_duration_soak: ['p(95)<200'],
    search_duration_soak: ['p(95)<500'],
  },

  summaryTrendStats: ['avg', 'min', 'med', 'max', 'p(90)', 'p(95)', 'p(99)'],
};

// ── Setup ─────────────────────────────────────────────────────────────────────
export function setup() {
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

  if (roll < 0.25) {
    // 25% — Thoughts list (most-read endpoint)
    group('thoughts_list', () => {
      const res = http.get(`${BASE_URL}/api/thoughts?limit=20`, {
        headers,
        tags: { type: 'non-ai', endpoint: 'thoughts-list' },
      });
      thoughtsListDuration.add(res.timings.duration);
      check(res, {
        'thoughts list status 200': (r) => r.status === 200,
        'thoughts list response time OK': (r) => r.timings.duration < 200,
      });
    });

  } else if (roll < 0.45) {
    // 20% — Text capture then categorize (full AI write path for soak)
    group('capture_and_categorize', () => {
      // Step 1: capture a thought
      const captureTexts = [
        'Research note: serverless functions could reduce infra cost by 40%',
        'Personal goal for the quarter — read two technical books per month',
        'Team building activity ideas for the offsite next quarter',
        'Tech debt: refactor the auth module to use dependency injection',
        'Explore switching the build pipeline from Jenkins to GitHub Actions',
      ];
      const text = captureTexts[Math.floor(Math.random() * captureTexts.length)];

      const captureRes = http.post(
        `${BASE_URL}/api/thoughts/capture`,
        JSON.stringify({ text }),
        {
          headers,
          tags: { type: 'non-ai', endpoint: 'capture' },
        },
      );
      const captureOk = check(captureRes, {
        'capture status 201': (r) => r.status === 201,
      });

      if (!captureOk) return;

      const thoughtId = captureRes.json('id');
      if (!thoughtId) return;

      sleep(0.1); // brief pause before categorization

      // Step 2: categorize (Pro endpoint — invokes mocked Claude API)
      const catRes = http.post(
        `${BASE_URL}/api/thoughts/${thoughtId}/categorize`,
        null,
        {
          headers,
          tags: { type: 'categorization', endpoint: 'categorize' },
        },
      );
      categorizationDuration.add(catRes.timings.duration);
      check(catRes, {
        // 403 is acceptable for free-tier users in the pool
        'categorize status 200 or 403': (r) => r.status === 200 || r.status === 403,
        'categorization time OK': (r) => r.timings.duration < 1000,
      });
    });

  } else if (roll < 0.60) {
    // 15% — Audio transcription (invokes mocked Whisper API with 3–8s latency)
    group('audio_transcription', () => {
      // Minimal valid WebM audio blob for testing — real audio not required
      // since the mock server ignores the file content and returns a transcript
      const minimalAudioBytes = new Uint8Array([
        0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81,
        0x01, 0x42, 0xf7, 0x81, 0x01, 0x42, 0xf2, 0x81,
        0x04, 0x42, 0xf3, 0x81, 0x08, 0x42, 0x82, 0x84,
        0x77, 0x65, 0x62, 0x6d, 0x42, 0x87, 0x81, 0x02,
      ]).buffer;

      const formData = {
        audio: http.file(minimalAudioBytes, 'capture.webm', 'audio/webm'),
      };

      const res = http.post(`${BASE_URL}/api/thoughts/capture`, formData, {
        headers: { Authorization: `Bearer ${token}` },
        tags: { type: 'transcription', endpoint: 'capture-audio' },
        // Transcription may legitimately take up to 10s (AC-4)
        timeout: '15s',
      });
      transcriptionDuration.add(res.timings.duration);
      check(res, {
        'audio capture status 201': (r) => r.status === 201,
        'transcription time OK': (r) => r.timings.duration < 10000,
      });
    });

  } else if (roll < 0.75) {
    // 15% — Filtered search by category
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
        'search time OK': (r) => r.timings.duration < 500,
      });
    });

  } else {
    // 25% — Action items + health check (dashboard view)
    group('dashboard', () => {
      const responses = http.batch([
        {
          method: 'GET',
          url: `${BASE_URL}/api/action-items?limit=10`,
          params: { headers, tags: { type: 'non-ai', endpoint: 'action-items' } },
        },
        {
          method: 'GET',
          url: `${BASE_URL}/health`,
          params: { tags: { type: 'non-ai', endpoint: 'health' } },
        },
      ]);

      check(responses[0], { 'action items status 200': (r) => r.status === 200 });
      check(responses[1], { 'health check status 200': (r) => r.status === 200 });
    });
  }

  // Think-time: 0.5–3s to simulate realistic human interaction pace
  sleep(Math.random() * 2.5 + 0.5);
}

// ── Report generation ─────────────────────────────────────────────────────────
export function handleSummary(data) {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  return {
    [`results/soak-${timestamp}.html`]: htmlReport(data),
    stdout: textSummary(data, { indent: '  ', enableColors: true }),
    [`results/soak-${timestamp}.json`]: JSON.stringify(data, null, 2),
  };
}
