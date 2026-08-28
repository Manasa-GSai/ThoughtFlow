/**
 * data-seed.js — k6 setup helper for creating test user pools and initial data.
 *
 * Called from scenario setup() functions before VUs start. Creates a pool of
 * test user accounts and seeds each with a small number of thoughts so that
 * GET /api/thoughts returns realistic data during the load test.
 *
 * For the search scenario requiring 10,000 thoughts per user, run the SQL
 * seed script first:
 *   psql $DATABASE_URL -f load-tests/scripts/seed-database.sql
 *
 * Environment variables:
 *   BASE_URL        — API base URL (default: http://localhost:3000)
 *   USER_POOL_SIZE  — Number of test accounts to create (default: 50)
 *   SEED_THOUGHTS   — Thoughts to seed per user on top of search data (default: 5)
 */

import http from 'k6/http';
import { sleep } from 'k6';
import { registerUser, BASE_URL } from './auth.js';

const USER_POOL_SIZE = parseInt(__ENV.USER_POOL_SIZE || '50');
const SEED_THOUGHTS_PER_USER = parseInt(__ENV.SEED_THOUGHTS || '5');

// Representative thought texts spanning all system categories.
// Used to generate varied thought content during seeding.
const SAMPLE_THOUGHTS = [
  'Remember to review the quarterly budget proposal before the Friday all-hands',
  'Pick up groceries after work — milk, eggs, sourdough bread, and ground coffee',
  'Idea for improving onboarding: add contextual tooltips to each capture screen',
  'Schedule follow-up meeting with engineering about the deployment pipeline refactor',
  'Book dentist appointment for next month — checkup is 6 months overdue',
  'Research deep-focus productivity techniques for the engineering blog post',
  'Call mom on Sunday to catch up and discuss Thanksgiving travel plans',
  'Look into ergonomic standing desk options — back has been bothering me',
  'Draft Q3 retrospective blog post covering what we learned from the migration',
  'Review open pull requests before standup — three have been waiting since Monday',
  'Need to renew car insurance before the end of the month',
  'Prepare demo slides for the product review on Thursday afternoon',
  'Look into yoga or pilates classes that fit the morning schedule',
  'Email the vendor about the outstanding invoice from September',
  'Brainstorm names for the new internal tool we are building',
];

/**
 * Creates a pool of test users, seeds each with initial thoughts, and returns
 * the pool for VU distribution.
 *
 * This function is designed to run inside k6 setup() — it executes synchronously
 * in a single goroutine before VUs start. Creating users in setup() avoids
 * polluting the test's error rate and latency metrics.
 *
 * @returns {{ users: Array<{ email, password, userId, accessToken }> }}
 */
export function seedTestData() {
  console.log(
    `[data-seed] Creating ${USER_POOL_SIZE} test users with ${SEED_THOUGHTS_PER_USER} thoughts each...`,
  );

  const users = [];

  for (let i = 0; i < USER_POOL_SIZE; i++) {
    let user;
    try {
      user = registerUser(i);
    } catch (e) {
      console.error(`[data-seed] Failed to register user ${i}: ${e.message}`);
      continue;
    }

    seedThoughtsForUser(user.accessToken, SEED_THOUGHTS_PER_USER);
    users.push(user);

    // Throttle registration to avoid triggering the auth rate limiter
    // (default: 3 registrations / 60s per IP in production; staging is more lenient)
    if ((i + 1) % 3 === 0) {
      sleep(1);
    }
  }

  if (users.length === 0) {
    throw new Error('[data-seed] No test users were created — aborting test');
  }

  console.log(
    `[data-seed] Setup complete: ${users.length} users, ~${users.length * SEED_THOUGHTS_PER_USER} thoughts`,
  );
  return { users };
}

/**
 * Seeds N text-based thoughts for the given user via the capture API.
 * Text thoughts are used (not audio) to avoid needing the mock transcription server during setup.
 *
 * @param {string} accessToken
 * @param {number} count
 */
function seedThoughtsForUser(accessToken, count) {
  for (let i = 0; i < count; i++) {
    const text = SAMPLE_THOUGHTS[i % SAMPLE_THOUGHTS.length];
    http.post(
      `${BASE_URL}/api/thoughts/capture`,
      JSON.stringify({ text }),
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        tags: { type: 'setup' },
      },
    );
  }
}

export { USER_POOL_SIZE, BASE_URL };
