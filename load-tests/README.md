# ThoughtFlow Load Tests

Performance validation suite for the ThoughtFlow API. Tests simulate realistic traffic patterns for 5K DAU making 15 captures/day, validate all performance SLAs, and generate HTML reports with p50/p95/p99 breakdowns.

## Performance SLAs Validated

| Endpoint Type       | Threshold     | k6 Metric Tag      | Acceptance Criterion |
|---------------------|---------------|--------------------|----------------------|
| Non-AI endpoints    | p95 < 200ms   | `type:non-ai`      | AC-3                 |
| Transcription       | p95 < 10s     | `type:transcription` | AC-4               |
| Categorization      | p95 < 1s      | `type:categorization` | AC-5              |
| Search (10K thoughts)| p95 < 500ms  | `type:search`      | AC-6                 |
| Error rate          | < 1%          | `http_req_failed`  | AC-7                 |

## Prerequisites

### Install k6

```bash
# macOS
brew install k6

# Linux (Ubuntu/Debian)
sudo gpg -k
sudo gpg --no-default-keyring --keyring /usr/share/keyrings/k6-archive-keyring.gpg \
  --keyserver hkp://keyserver.ubuntu.com:80 --recv-keys C5AD17C747E3415A3642D57D77C6C491D6AC1D69
echo "deb [signed-by=/usr/share/keyrings/k6-archive-keyring.gpg] https://dl.k6.io/deb stable main" \
  | sudo tee /etc/apt/sources.list.d/k6.list
sudo apt-get update && sudo apt-get install k6
```

### Start Mock AI Servers

Load tests must **not** call real Whisper or Claude APIs. Always start the mock servers first:

```bash
# Start both mock servers in background
./load-tests/mock-server/start-mocks.sh

# Or in foreground (useful for debugging)
./load-tests/mock-server/start-mocks.sh --foreground
```

### Configure the API for Load Testing

Start the ThoughtFlow API pointing at the mock servers:

```bash
WHISPER_API_URL=http://localhost:8081/v1/audio/transcriptions \
CLAUDE_API_URL=http://localhost:8082/v1/messages \
OPENAI_API_KEY=mock-key-not-validated \
ANTHROPIC_API_KEY=mock-key-not-validated \
DATABASE_URL=postgres://user:pass@localhost:5432/thoughtflow_loadtest \
npm start
```

> **Important:** Use a dedicated load test database (`thoughtflow_loadtest`), not your development or staging database.

### Seed Search Data (for soak test)

The soak scenario tests search with 10,000 thoughts in the database. Run the SQL seed before that test:

```bash
psql $DATABASE_URL -f load-tests/scripts/seed-database.sql
```

This also creates a dedicated search test user:
- **Email:** `loadtest-search@thoughtflow-test.invalid`
- **Password:** `LoadTest@123456`

## Running Scenarios

All scenarios accept these environment variables:
| Variable        | Default                  | Description                         |
|-----------------|--------------------------|-------------------------------------|
| `BASE_URL`      | `http://localhost:3000`  | ThoughtFlow API base URL            |
| `USER_POOL_SIZE`| `50`                     | Number of test user accounts to create |
| `SEED_THOUGHTS` | `5`                      | Thoughts to seed per user in setup  |

Make sure the `results/` directory exists before running:

```bash
mkdir -p load-tests/results
```

### Steady-State (AC-1, AC-3, AC-6, AC-7)

Simulates 500 concurrent VUs for 10 minutes — normal daytime load.

```bash
k6 run \
  --out json=load-tests/results/steady-state.json \
  -e BASE_URL=http://localhost:3000 \
  load-tests/k6/scenarios/steady-state.js
```

### Morning Burst (AC-2, AC-3, AC-7)

Simulates the 7–9 AM rush where 40% of daily traffic concentrates. Ramps from 500 to 2,000 VUs over 2 minutes.

```bash
k6 run \
  --out json=load-tests/results/burst.json \
  -e BASE_URL=http://localhost:3000 \
  -e USER_POOL_SIZE=100 \
  load-tests/k6/scenarios/burst.js
```

### Soak (AC-3, AC-4, AC-5, AC-6, AC-7, AC-9)

Runs 1,000 VUs for 30 minutes. Tests the full AI pipeline and validates stability over time (memory leaks, connection pool exhaustion). **Requires mock servers and SQL seed.**

```bash
k6 run \
  --out json=load-tests/results/soak.json \
  -e BASE_URL=http://localhost:3000 \
  load-tests/k6/scenarios/soak.js
```

### Stop Mock Servers

```bash
node load-tests/mock-server/stop-mocks.js
```

## Report Generation

Each scenario generates an HTML report via [k6-reporter](https://github.com/benc-uk/k6-reporter) in the `results/` directory. Reports include:

- p50 / p95 / p99 latencies per endpoint
- Error rate over time
- Throughput (requests/second)
- SLA pass/fail summary (highlighted in red/green)
- VU ramp chart

Reports are timestamped: `results/steady-state-2026-08-28T10-30-00-000Z.html`

## Database Connection Pool Monitoring (AC-9)

Database pool utilisation (AC-9: < 80% under peak load) is monitored via the Prometheus metrics endpoint, not k6 directly.

During load tests, scrape `/metrics` and check the `pg_pool_utilization` gauge:

```bash
# While the soak test is running, poll the metrics endpoint:
watch -n 5 'curl -s http://localhost:3000/metrics | grep pg_pool'
```

For production validation, configure an alert in the monitoring stack (see `monitoring/alerts.yml`).

## CI Integration

Load tests run in CI on `workflow_dispatch` (manual trigger) and automatically on release branches. See `.github/workflows/load-tests.yml`.

To run load tests in CI against staging:

```bash
gh workflow run load-tests.yml \
  -f environment=staging \
  -f scenario=steady-state
```

## Traffic Pattern Rationale

- **5K DAU × 15 captures/day = 75K daily requests**
- Morning burst (7–9 AM, 2h window): 40% of traffic = 30K requests ÷ 120 min = **250 req/min peak**
- At 2,000 VUs with 0.3–1.3s think-time: ~1,500–6,000 req/min — exceeds burst target, validating headroom
- Steady state (remaining 22h, 60% traffic): 45K ÷ 1320 min = **34 req/min** → 500 VUs with 1.5–2s think-time

## Bottleneck Identification

If any SLA threshold fails, the HTML report highlights the failing percentile. Common bottlenecks:

| Symptom                          | Likely Cause                         | Follow-up                          |
|----------------------------------|--------------------------------------|------------------------------------|
| Non-AI p95 > 200ms               | DB query without index, N+1 queries  | Analyse slow query log             |
| Search p95 > 500ms               | Missing index on `category` column   | Add `CREATE INDEX` on thoughts     |
| Transcription p95 > 10s          | Whisper mock delay exceeds threshold | Verify mock latency config         |
| Categorization p95 > 1s          | Claude mock delay too high           | Verify mock latency config         |
| Error rate > 1%                  | Rate limiter too aggressive          | Review rate limit config           |
| DB pool > 80%                    | Too many concurrent DB connections   | Tune PgBouncer pool size           |
