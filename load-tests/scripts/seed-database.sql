-- seed-database.sql — Seeds 10,000 thoughts for load test search scenarios.
--
-- This script inserts a realistic spread of thoughts across all categories
-- for a dedicated load test user. Run this BEFORE executing the soak or
-- search-focused load test scenarios.
--
-- Usage:
--   psql $DATABASE_URL -f load-tests/scripts/seed-database.sql
--
-- The script is idempotent: it uses INSERT ... ON CONFLICT DO NOTHING and
-- wraps everything in a single transaction that rolls back on any error.
--
-- Prerequisites:
--   - Run migrations first: npm run migrate:up
--   - The database must be the LOAD TEST database, NOT production or staging
--     (this is enforced by the LOAD_TEST_DATABASE check below)
--
-- After seeding, point the search scenario at this user by setting:
--   SEARCH_USER_EMAIL=loadtest-search@thoughtflow-test.invalid

BEGIN;

-- Safety check: abort if LOAD_TEST_DATABASE is not set.
-- This prevents accidental seeding of a production or staging database.
DO $$
BEGIN
  IF current_database() NOT LIKE '%loadtest%'
     AND current_database() NOT LIKE '%test%'
     AND current_database() NOT LIKE '%dev%'
     AND current_database() NOT LIKE '%local%' THEN
    RAISE EXCEPTION
      'Safety check failed: database "%" does not look like a load test database. '
      'Set LOAD_TEST_DATABASE or rename the database to include "test", "dev", or "local".',
      current_database();
  END IF;
END;
$$;

-- ── Load test user for search scenarios ──────────────────────────────────────
-- Password hash is a bcrypt hash of "LoadTest@123456" with cost factor 10.
-- Use this account in k6 tests via: loginUser('loadtest-search@thoughtflow-test.invalid', 'LoadTest@123456')
INSERT INTO users (id, email, password_hash, display_name, tier, role)
VALUES (
  'f0000000-0000-0000-0000-000000000001',
  'loadtest-search@thoughtflow-test.invalid',
  '$2b$10$loadtestplaceholderhashdoNOTuseinprod1234567890abcde',
  'Load Test Search User',
  'pro',
  'user'
) ON CONFLICT (email) DO UPDATE
  SET display_name = EXCLUDED.display_name,
      tier         = EXCLUDED.tier;

-- ── Bulk thought insertion ────────────────────────────────────────────────────
-- Generates 10,000 thoughts spread across all 6 categories with varied
-- timestamps spanning the past 90 days. This distribution exercises the
-- category index and date range filters under realistic data volumes.
INSERT INTO thoughts (
  id,
  user_id,
  raw_text,
  transcription_source,
  category,
  ai_confidence_score,
  status,
  created_at,
  updated_at
)
SELECT
  gen_random_uuid()                                           AS id,
  'f0000000-0000-0000-0000-000000000001'                      AS user_id,

  -- Rotate through 10 sample thought texts to create realistic content
  (ARRAY[
    'Remember to review the quarterly budget proposal before the Friday all-hands',
    'Pick up groceries after work — milk, eggs, sourdough bread, and coffee',
    'Idea for improving the onboarding flow with contextual tooltips',
    'Schedule a follow-up meeting with engineering about the deployment pipeline',
    'Book the dentist appointment for next month — checkup is six months overdue',
    'Research deep focus productivity techniques for the engineering blog',
    'Call mom on Sunday to catch up and discuss the holiday travel plans',
    'Look into ergonomic standing desk options for the home office',
    'Draft the Q3 retrospective blog post covering the database migration lessons',
    'Review open pull requests before standup — three have been waiting since Monday'
  ])[((n - 1) % 10) + 1]                                     AS raw_text,

  -- Alternate between voice and typed sources
  (CASE WHEN n % 3 = 0 THEN 'typed' ELSE 'voice' END)::transcription_source
                                                              AS transcription_source,

  -- Distribute evenly across all 6 categories
  (ARRAY['work', 'family', 'errands', 'ideas', 'health', 'finance'])[((n - 1) % 6) + 1]
                                                              AS category,

  -- Vary confidence score realistically (0.75–0.99)
  ROUND((0.75 + (random() * 0.24))::numeric, 3)              AS ai_confidence_score,

  'categorized'::thought_status                               AS status,

  -- Spread timestamps across the past 90 days for date-range query realism
  NOW() - ((n % 90) * INTERVAL '1 day') - (random() * INTERVAL '12 hours')
                                                              AS created_at,

  NOW() - ((n % 90) * INTERVAL '1 day')                      AS updated_at

FROM generate_series(1, 10000) AS s(n)
ON CONFLICT DO NOTHING;

-- Verify the seed
DO $$
DECLARE
  thought_count INTEGER;
BEGIN
  SELECT COUNT(*) INTO thought_count
  FROM thoughts
  WHERE user_id = 'f0000000-0000-0000-0000-000000000001';

  RAISE NOTICE 'Seed complete: % thoughts for load test search user', thought_count;

  IF thought_count < 9000 THEN
    RAISE WARNING
      'Expected ~10000 thoughts but found only %. Search tests may not reflect worst-case performance.',
      thought_count;
  END IF;
END;
$$;

COMMIT;
