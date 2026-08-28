# External API Failures Runbook

**Service:** ThoughtFlow API  
**External APIs:** OpenAI Whisper, Anthropic Claude, Stripe

> **Review reminder:** Verify circuit breaker thresholds and degraded-mode behavior after
> any code change to `src/services/transcription` or `src/services/ai-categorization`.  
> Last reviewed: 2026-08-28

---

## Overview

ThoughtFlow integrates with three external APIs:

| Provider | Purpose | Circuit Breaker | Degraded Mode |
|----------|---------|-----------------|---------------|
| OpenAI Whisper | Voice transcription | Opens after 5 consecutive failures | Thought saved without transcript; user notified |
| Anthropic Claude | AI categorization (Pro tier) | Opens after 3 consecutive failures | Thought saved without AI tags |
| Stripe | Subscription management | N/A (webhooks only) | Payment processing unavailable; existing subscriptions unaffected |

The application is designed so that **no thought is ever lost** due to an external API failure.
Audio uploads are stored in S3 immediately on receipt and transcription/categorization
are retried asynchronously.

---

## Scenario 1 — OpenAI Whisper API Outage

### Alert

`WhisperApiHighErrorRate` — Whisper API error rate > 10% for 5 minutes (severity: critical).

### Step 1 — Confirm the outage is external, not internal

```bash
# 1. Check the Whisper error rate metric
curl -s 'http://prometheus.thoughtflow.internal/api/v1/query' \
  --data-urlencode 'query=sum(rate(whisper_api_errors_total[5m])) / sum(rate(whisper_api_duration_seconds_count[5m]))' | \
  jq '.data.result[0].value[1]'
# If > 0.10 (10%), Whisper is having issues

# 2. Check the OpenAI status page
curl -s https://status.openai.com/api/v2/status.json | jq '{status: .status.description, updated: .page.updated_at}'
# Look for incidents affecting the Whisper / Audio API

# 3. Test the Whisper API directly
OPENAI_KEY=$(aws secretsmanager get-secret-value \
  --secret-id thoughtflow/production/api-keys \
  --query SecretString --output text | jq -r .openai_api_key)

curl -sf https://api.openai.com/v1/models \
  -H "Authorization: Bearer ${OPENAI_KEY}" \
  -o /dev/null -w "HTTP %{http_code}\n"
# Expected: HTTP 200. Any 5xx or timeout confirms an OpenAI-side issue.
```

### Step 2 — Circuit breaker behavior

The application automatically opens the circuit breaker after 5 consecutive Whisper failures.
While the circuit is open:
- New voice captures are saved to S3 immediately (no data loss).
- Transcription is queued for retry — the retry queue is backed by the database.
- Users see a message: "Your thought has been saved. Transcription is in progress."
- The circuit automatically attempts a probe request every 60 seconds. It closes when
  Whisper returns a successful response.

Verify circuit breaker state:

```bash
# Check application logs for circuit breaker state changes
aws logs filter-log-events \
  --log-group-name /aws/apprunner/thoughtflow-production-api \
  --start-time $(date -u -d '30 minutes ago' +%s000) \
  --filter-pattern '"circuit breaker" OR "CircuitBreaker"' \
  --query 'events[*].message' \
  --output text | head -20
```

Expected log output when circuit opens:
```json
{"level":"warn","message":"Whisper circuit breaker OPEN — 5 consecutive failures","service":"transcription","timestamp":"..."}
```

Expected log output when circuit closes:
```json
{"level":"info","message":"Whisper circuit breaker CLOSED — probe request succeeded","service":"transcription","timestamp":"..."}
```

### Step 3 — Manual retry of queued transcriptions

When Whisper recovers, the circuit closes and the retry queue processes automatically.
If you need to trigger an immediate retry (e.g., after a long outage):

```bash
# Retrieve DB credentials
DB_CREDS=$(aws secretsmanager get-secret-value \
  --secret-id thoughtflow/production/db-credentials \
  --query SecretString --output text)
DB_HOST=$(echo "${DB_CREDS}" | jq -r .host)
DB_USER=$(echo "${DB_CREDS}" | jq -r .username)
DB_PASS=$(echo "${DB_CREDS}" | jq -r .password)
DB_NAME=$(echo "${DB_CREDS}" | jq -r .dbname)

# Count pending transcriptions
PGPASSWORD="${DB_PASS}" psql \
  -h "${DB_HOST}" -U "${DB_USER}" -d "${DB_NAME}" \
  -c "SELECT COUNT(*), MAX(created_at) AS oldest
      FROM thoughts
      WHERE transcription_status = 'pending'
        AND audio_object_key IS NOT NULL;"

# The application's background worker picks these up automatically.
# To force an immediate retry cycle, restart the App Runner service:
SERVICE_ARN=$(aws apprunner list-services \
  --query "ServiceSummaryList[?ServiceName=='thoughtflow-production-api'].ServiceArn" \
  --output text)
aws apprunner update-service --service-arn "${SERVICE_ARN}"
```

### Step 4 — Monitor recovery

After Whisper recovers, monitor the queue draining rate:

```bash
# Watch transcription success rate recover (run every 2 minutes)
curl -s 'http://prometheus.thoughtflow.internal/api/v1/query' \
  --data-urlencode 'query=sum(rate(whisper_api_duration_seconds_count[5m])) - sum(rate(whisper_api_errors_total[5m]))' | \
  jq '.data.result[0].value[1]'
# Should be a positive number and increasing as the queue drains
```

### Step 5 — Communicate to users (extended outage > 30 minutes)

Coordinate with the product team to post on the status page:

```
Service Notice: Voice transcription is temporarily delayed.
Your recordings have been saved and will be transcribed automatically
when service is restored. No action is required.
```

---

## Scenario 2 — Anthropic Claude API Outage

### Alert

No dedicated alert fires for Claude failures alone (categorization is Pro-only, non-blocking).
The `HighHttpErrorRate` alert may fire if Claude errors cause unhandled promise rejections.

Monitor the AI Dashboard: `https://monitoring.thoughtflow.internal/d/ai-apis`

### Step 1 — Confirm the outage

```bash
# 1. Check the Anthropic status page
curl -s https://status.anthropic.com/api/v2/status.json | \
  jq '{status: .status.description, updated: .page.updated_at}'

# 2. Check Claude error rate metric
curl -s 'http://prometheus.thoughtflow.internal/api/v1/query' \
  --data-urlencode 'query=sum(rate(claude_api_errors_total[5m])) / sum(rate(claude_api_duration_seconds_count[5m]))' | \
  jq '.data.result[0].value[1]'

# 3. Test the Claude API directly
ANTHROPIC_KEY=$(aws secretsmanager get-secret-value \
  --secret-id thoughtflow/production/api-keys \
  --query SecretString --output text | jq -r .anthropic_api_key)

curl -sf https://api.anthropic.com/v1/models \
  -H "x-api-key: ${ANTHROPIC_KEY}" \
  -H "anthropic-version: 2023-06-01" \
  -o /dev/null -w "HTTP %{http_code}\n"
# Expected: HTTP 200
```

### Step 2 — Degraded mode behavior

The application handles Claude failures with graceful degradation. When the circuit breaker
opens (after 3 consecutive failures):
- Voice transcription continues to work normally (Whisper is unaffected).
- AI categorization is skipped. Thoughts are saved without categories/tags.
- Pro-tier users see a note: "AI categorization is temporarily unavailable."
- Categorization retries are queued for when the circuit closes.

**No user data is lost.** The text transcript is always saved first; categorization is applied
asynchronously afterward.

Verify the degraded mode is active:

```bash
aws logs filter-log-events \
  --log-group-name /aws/apprunner/thoughtflow-production-api \
  --start-time $(date -u -d '30 minutes ago' +%s000) \
  --filter-pattern '"claude" "degraded" OR "claude" "skipping"' \
  --query 'events[*].message' \
  --output text | head -10
```

### Step 3 — Retry pending categorizations after recovery

```bash
# Count thoughts pending categorization
PGPASSWORD="${DB_PASS}" psql \
  -h "${DB_HOST}" -U "${DB_USER}" -d "${DB_NAME}" \
  -c "SELECT COUNT(*) AS pending_categorizations
      FROM thoughts
      WHERE categorization_status = 'pending'
        AND transcription_status = 'completed'
        AND user_tier = 'pro';"

# The background worker retries these automatically when the circuit closes.
# To force immediate retry:
aws apprunner update-service --service-arn "${SERVICE_ARN}"
```

### Step 4 — Extended outage communication

If Claude is down for more than 1 hour, coordinate with the product team:

```
Service Notice: AI categorization (tags and categories) is temporarily paused.
Voice capture and transcription are working normally. Your thoughts are being saved.
AI categorization will resume automatically once the service is restored.
```

---

## Scenario 3 — Stripe Outage

### Impact

A Stripe outage prevents new subscription upgrades (Free → Pro) and payment processing.
**Existing Pro subscriptions are not affected** — tier status is cached in the database.

### Step 1 — Confirm the outage

```bash
# Check Stripe status page
curl -s https://status.stripe.com/api/v2/status.json | \
  jq '{status: .status.description, updated: .page.updated_at}'
```

### Step 2 — Impact assessment

```bash
# Check Stripe webhook delivery failures in application logs
aws logs filter-log-events \
  --log-group-name /aws/apprunner/thoughtflow-production-api \
  --start-time $(date -u -d '1 hour ago' +%s000) \
  --filter-pattern '"stripe" "webhook" OR "stripe" "error"' \
  --query 'events[*].message' \
  --output text | head -30

# Check for failed webhook events in the database
PGPASSWORD="${DB_PASS}" psql \
  -h "${DB_HOST}" -U "${DB_USER}" -d "${DB_NAME}" \
  -c "SELECT status, COUNT(*) FROM stripe_webhook_events
      WHERE created_at > NOW() - INTERVAL '2 hours'
      GROUP BY status;"
```

### Step 3 — No action required for most scenarios

Stripe outages are self-healing:
- Stripe retries failed webhook deliveries for up to 3 days.
- The application uses idempotent webhook handling — replaying a webhook is safe.
- Existing Pro users retain access (tier cached in DB).

### Step 4 — Replay missed webhooks after recovery

If Stripe's retry policy exhausts (very rare — 3-day window), replay webhooks manually:

```bash
STRIPE_KEY=$(aws secretsmanager get-secret-value \
  --secret-id thoughtflow/production/api-keys \
  --query SecretString --output text | jq -r .stripe_secret_key)

# List recent events from the Stripe API
curl -s "https://api.stripe.com/v1/events?limit=50&type=checkout.session.completed" \
  -u "${STRIPE_KEY}:" | jq '.data[*].{id: .id, created: .created, type: .type}'

# Replay a specific event (replace evt_XXXXX with the actual event ID)
curl -s -X POST "https://api.stripe.com/v1/webhook_endpoints/we_XXXXX/events/evt_XXXXX/resend" \
  -u "${STRIPE_KEY}:"
```

### Step 5 — Communication for extended outage (> 4 hours)

Coordinate with product/support team:

```
Notice: Subscription upgrades are temporarily unavailable.
Existing subscriptions are unaffected. We apologize for the inconvenience.
```

---

## Circuit Breaker Configuration Reference

The circuit breaker is configured in `src/config/circuit-breaker.ts`. Key settings:

| Service | Failure Threshold | Probe Interval | Timeout per Request |
|---------|------------------|----------------|---------------------|
| Whisper | 5 consecutive failures | 60 seconds | 30 seconds |
| Claude | 3 consecutive failures | 30 seconds | 10 seconds |

To adjust these thresholds (requires code change + deployment):

```typescript
// src/config/circuit-breaker.ts
export const CIRCUIT_BREAKER_CONFIG = {
  whisper: {
    failureThreshold: 5,
    probeIntervalMs: 60_000,
    timeoutMs: 30_000,
  },
  claude: {
    failureThreshold: 3,
    probeIntervalMs: 30_000,
    timeoutMs: 10_000,
  },
};
```

---

## Escalation

| Condition | Escalate To |
|-----------|-------------|
| Whisper outage > 2 hours | Engineering Lead |
| Claude outage > 2 hours | Engineering Lead |
| Stripe outage with payment failures | Engineering Lead + Finance team |
| Audio files at risk (S3 lifecycle deletion before retry) | Engineering Lead immediately |
