/**
 * auth.js — k6 helper for authentication flows.
 *
 * Provides register, login, and token utilities used by all load test scenarios.
 * These helpers are designed to be called from k6 setup() or VU iterations.
 *
 * NOTE: k6 runs in a Goja (ES5.1+) runtime — no Node.js built-ins available.
 */

import http from 'k6/http';
import { check } from 'k6';

export const BASE_URL = __ENV.BASE_URL || 'http://localhost:3000';

/**
 * Registers a new unique test user.
 * Should only be called during setup() to avoid rate limit collisions during the test run.
 *
 * @param {number} index - Unique index for this user (used to build a unique email)
 * @returns {{ email: string, password: string, userId: string, accessToken: string }}
 */
export function registerUser(index) {
  const email = `loadtest_${index}_${Date.now()}@thoughtflow-test.invalid`;
  const password = 'LoadTest@123456';

  const res = http.post(
    `${BASE_URL}/api/auth/register`,
    JSON.stringify({
      email,
      password,
      displayName: `Load Test User ${index}`,
    }),
    {
      headers: { 'Content-Type': 'application/json' },
      tags: { type: 'setup' },
    },
  );

  if (res.status !== 201) {
    throw new Error(
      `Registration failed for user index ${index}: HTTP ${res.status} — ${res.body}`,
    );
  }

  const body = res.json();
  return {
    email,
    password,
    userId: body.user.id,
    accessToken: body.access_token,
  };
}

/**
 * Logs in with email + password and returns a fresh access token.
 * Safe to call in VU iterations when a token has expired or is unavailable.
 *
 * @param {string} email
 * @param {string} password
 * @returns {string|null} access token, or null if login failed
 */
export function loginUser(email, password) {
  const res = http.post(
    `${BASE_URL}/api/auth/login`,
    JSON.stringify({ email, password }),
    {
      headers: { 'Content-Type': 'application/json' },
      tags: { type: 'non-ai' },
    },
  );

  const ok = check(res, {
    'login status 200': (r) => r.status === 200,
    'login returns access_token': (r) => !!r.json('access_token'),
  });

  if (!ok) {
    return null;
  }

  return res.json('access_token');
}

/**
 * Returns HTTP headers with the provided Bearer token.
 *
 * @param {string} token
 * @returns {Object} headers map
 */
export function authHeaders(token) {
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
}

/**
 * Returns JSON-only headers (no auth) for public endpoints.
 */
export function jsonHeaders() {
  return { 'Content-Type': 'application/json' };
}
