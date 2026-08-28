# Incident Response Playbook

**Service:** ThoughtFlow  
**On-Call Tool:** PagerDuty  
**Slack Incident Channel:** `#incidents`

> **Review reminder:** Walk through the severity matrix and communication templates with the
> team quarterly. Last reviewed: 2026-08-28

---

## Overview

This playbook defines how ThoughtFlow engineers respond to production incidents.
Every on-call engineer must read this before their first rotation.

The goal of incident response is: **restore service first, investigate second.**
Never sacrifice user impact for root-cause analysis during an active incident.

---

## Severity Classification

Classify the incident within 5 minutes of acknowledgment. Misclassification is acceptable —
reassess as you learn more and communicate changes to stakeholders.

| Severity | Definition | Examples | Response SLA |
|----------|------------|---------|--------------|
| **P1 — Critical** | Production fully down or data loss in progress | API returning 5xx for >5% of requests, database unreachable, data deleted | 15 minutes to first action |
| **P2 — Major** | Significant user impact, core feature unavailable | Transcription failing for >50% of users, authentication down | 30 minutes to first action |
| **P3 — Minor** | Partial degradation, workaround available | AI categorization failing (transcription still works), slow API responses | 4 business hours |
| **P4 — Low** | Minor issue, no user impact | Single alert firing without user-visible effect, cosmetic UI bug | Next sprint |

P1 and P2 require real-time updates. P3 and P4 are handled via the normal ticket queue.

---

## Escalation Paths

### P1 — Critical

1. **On-call engineer** — Primary responder. Acknowledges PagerDuty alert immediately.
   Has 15 minutes to triage before escalating.
2. **Engineering Lead** — Auto-escalated after 15 minutes if unacknowledged.
   Must be looped in for any P1 regardless (Slack DM or call).
3. **CTO** — Loop in if data loss is confirmed or the incident exceeds 30 minutes.

### P2 — Major

1. **On-call engineer** — Primary responder.
2. **Engineering Lead** — Notify via Slack `#incidents` channel. No page required unless
   incident escalates to P1.

### P3 / P4

Handled by the on-call engineer during business hours. No escalation required.

### Escalation Contacts

Contacts are stored in PagerDuty under the `ThoughtFlow On-Call` schedule.  
For AWS-specific issues: AWS Support (Business/Enterprise plan) via the AWS Support Console.

---

## Response Procedure

### Step 1 — Acknowledge (0–5 minutes)

1. Acknowledge the PagerDuty alert to stop escalation.
2. Join `#incidents` in Slack.
3. Post the incident start message (see Communication Templates below).
4. Open the Operations Dashboard: `https://monitoring.thoughtflow.internal/d/ops`

### Step 2 — Triage (5–15 minutes)

Identify the impact scope:

```bash
# 1. Check health endpoint
curl -sf https://api.thoughtflow.app/health | jq .

# 2. Check error rate (last 5 minutes)
curl -s 'http://prometheus.thoughtflow.internal/api/v1/query' \
  --data-urlencode 'query=sum(rate(http_requests_total{status_code=~"5.."}[5m])) / sum(rate(http_requests_total[5m]))' | \
  jq '.data.result[0].value[1]'

# 3. Check App Runner service status
aws apprunner describe-service \
  --service-arn $(aws apprunner list-services \
    --query "ServiceSummaryList[?ServiceName=='thoughtflow-production-api'].ServiceArn" \
    --output text) \
  --query 'Service.{Status:Status,UpdatedAt:UpdatedAt}' \
  --output table

# 4. Check database connectivity
aws rds describe-db-instances \
  --db-instance-identifier thoughtflow-production-db \
  --query 'DBInstances[0].{Status:DBInstanceStatus,AZ:AvailabilityZone}' \
  --output table

# 5. Check Redis
aws elasticache describe-cache-clusters \
  --cache-cluster-id thoughtflow-production-redis \
  --query 'CacheClusters[0].{Status:CacheClusterStatus,AZ:PreferredAvailabilityZone}'
```

### Step 3 — Classify and communicate (15 minutes)

- Assign a severity level based on the triage findings.
- Post a severity update in `#incidents`.
- If P1: notify Engineering Lead immediately.

### Step 4 — Investigate and remediate

Use the applicable runbook for the specific failure mode:

| Symptom | Runbook |
|---------|---------|
| High 5xx error rate after deployment | [Rollback Runbook](./rollback.md) |
| External AI API failures (Whisper/Claude) | [External API Failures](./external-api-failures.md) |
| Database unreachable or slow | [Database Operations](./database-operations.md) |
| Traffic spike or capacity issues | [Scaling Guide](./scaling.md) |
| Health check failing | [Health Check Failing](#health-check-failing) (this doc) |
| High latency | [High Latency](#high-latency) (this doc) |

### Step 5 — Verify recovery

After applying a fix:

```bash
# Confirm health
curl -sf https://api.thoughtflow.app/health | jq .

# Watch error rate stabilize
watch -n 10 "curl -s 'http://prometheus.thoughtflow.internal/api/v1/query' \
  --data-urlencode 'query=sum(rate(http_requests_total{status_code=~\"5..\"}[5m])) / sum(rate(http_requests_total[5m]))' | \
  jq '.data.result[0].value[1]'"

# Confirm no critical alerts remain
curl -s 'http://prometheus.thoughtflow.internal/api/v1/alerts' | \
  jq '[.data.alerts[] | select(.labels.severity=="critical") | {name: .labels.alertname, state: .state}]'
```

### Step 6 — Post-incident communication

Post a resolution message in `#incidents` and notify any stakeholders who were contacted
during the incident.

### Step 7 — Schedule post-incident review

For P1 and P2 incidents: schedule a post-incident review within 48 hours of resolution.
See [Post-Incident Review Process](#post-incident-review-process).

---

## Specific Incident Procedures

### High HTTP Error Rate

**Alert:** `HighHttpErrorRate` — HTTP 5xx > 5% for 5 minutes.

```bash
# 1. Was a deployment made in the last hour?
aws apprunner list-operations \
  --service-arn "${SERVICE_ARN}" \
  --query 'OperationSummaryList[0:3]' \
  --output table
# If yes, follow the Rollback Runbook.

# 2. Check application error logs
aws logs filter-log-events \
  --log-group-name /aws/apprunner/thoughtflow-production-api \
  --start-time $(date -u -d '15 minutes ago' +%s000) \
  --filter-pattern '"ERROR"' \
  --query 'events[*].message' \
  --output text | head -50

# 3. Check for database errors specifically
aws logs filter-log-events \
  --log-group-name /aws/apprunner/thoughtflow-production-api \
  --start-time $(date -u -d '15 minutes ago' +%s000) \
  --filter-pattern '"database" "error"' \
  --query 'events[*].message' \
  --output text | head -20
```

### Health Check Failing

**Alert:** `HealthCheckFailing` — `/health` returning non-200 for >2 minutes.

```bash
# 1. Attempt the health check manually
curl -sv https://api.thoughtflow.app/health 2>&1 | grep -E "< HTTP|{" | head -5

# 2. Check if App Runner container is running
aws apprunner describe-service \
  --service-arn "${SERVICE_ARN}" \
  --query 'Service.Status'
# If OPERATION_FAILED: follow the Rollback Runbook

# 3. Check container startup logs for crash loops
aws logs filter-log-events \
  --log-group-name /aws/apprunner/thoughtflow-production-api \
  --start-time $(date -u -d '10 minutes ago' +%s000) \
  --filter-pattern '"FATAL" OR "uncaughtException" OR "unhandledRejection"' \
  --query 'events[*].message' \
  --output text | head -30
```

### High Latency

**Alert:** `HighNonAiP95Latency` — p95 > 500ms for non-AI endpoints.

```bash
# 1. Identify the slow endpoint(s)
curl -s 'http://prometheus.thoughtflow.internal/api/v1/query' \
  --data-urlencode 'query=histogram_quantile(0.95, sum by (le, route) (rate(http_request_duration_seconds_bucket{route!~".*/(transcribe|categorize).*"}[5m])))' | \
  jq '[.data.result[] | {route: .metric.route, p95_ms: (.value[1] | tonumber * 1000 | round)}] | sort_by(-.p95_ms)'

# 2. Check database query latency
PGPASSWORD="${DB_PASS}" psql -h "${DB_HOST}" -U "${DB_USER}" -d "${DB_NAME}" \
  -c "SELECT query, calls, mean_exec_time, max_exec_time
      FROM pg_stat_statements
      ORDER BY mean_exec_time DESC LIMIT 10;"

# 3. Check Redis latency
redis-cli -h "${REDIS_HOST}" --latency-history -i 5

# 4. Check DB connection pool utilization
# See Database Operations runbook — Connection Pool Troubleshooting
```

---

## Communication Templates

### Incident Start

Post in `#incidents` within 5 minutes of acknowledgment:

```
🔴 INCIDENT STARTED — [Severity P1/P2]
Time: [UTC timestamp]
Summary: [One-sentence description of the problem]
Impact: [What users are experiencing]
Responder: @[your Slack handle]
Status: Investigating
```

### Status Update (every 15 minutes for P1, every 30 for P2)

```
🔄 INCIDENT UPDATE — [Severity]
Time: [UTC timestamp]
Progress: [What has been investigated/tried]
Current state: [Is it better/worse/same?]
Next step: [What you're doing next]
ETA: [Best estimate or "unknown"]
```

### Resolution

```
✅ INCIDENT RESOLVED
Time: [UTC timestamp]
Duration: [Start to resolution]
Summary: [What was wrong]
Resolution: [What was done to fix it]
Follow-up: Post-incident review scheduled for [date/time]
```

### Customer-Facing (via status page or email — coordinate with product team)

```
Subject: ThoughtFlow Service Disruption — [Date]

We experienced a disruption affecting [feature/service] from [start time] to [end time] UTC.

Impact: [What users experienced]

We have resolved the issue. [Optional: brief description of the cause]

We apologize for the disruption. We will share more details in our post-incident report.

— ThoughtFlow Engineering
```

> **Note:** Customer communications must be approved by the Engineering Lead or CTO before
> sending. Never speculate about causes or data impact in external communications without
> confirmation.

---

## Post-Incident Review Process

Mandatory for all P1 and P2 incidents. Optional (but encouraged) for P3.

### Timeline (48 hours from resolution)

| Time | Action |
|------|--------|
| 0 hours | Incident resolved; post resolution message |
| 2 hours | Primary responder writes the incident timeline while memory is fresh |
| 24 hours | Invite attendees; share draft document |
| 48 hours | Conduct the blameless post-incident review meeting |
| 1 week | Follow-up action items reviewed in team standup |

### Review Meeting Agenda (45 minutes)

1. **Timeline review** (10 min) — Walk through the incident from first alert to resolution.
2. **Impact assessment** (5 min) — Duration, affected users, data impact.
3. **Detection** (5 min) — How was the incident detected? Could it have been detected faster?
4. **Response** (10 min) — What went well? What slowed us down?
5. **Root cause** (10 min) — What caused the incident? (5 Whys technique)
6. **Action items** (5 min) — Specific tickets assigned to owners with due dates.

### Post-Incident Document Template

```markdown
# Post-Incident Review: [Incident Title]

**Date:** YYYY-MM-DD
**Severity:** P1 / P2
**Duration:** X hours Y minutes
**Affected users:** ~N (estimated from error logs)
**Author:** @[primary responder]
**Attendees:** @[list attendees]

## Timeline (all times UTC)

| Time | Event |
|------|-------|
| HH:MM | Alert fired / incident discovered |
| HH:MM | On-call acknowledged |
| HH:MM | [Key investigation step] |
| HH:MM | Root cause identified |
| HH:MM | Fix applied |
| HH:MM | Service restored |

## Root Cause

[Describe the technical root cause in 2–3 sentences.]

## Contributing Factors

- [Factor 1]
- [Factor 2]

## What Went Well

- [Thing 1]

## What Needs Improvement

- [Thing 1]

## Action Items

| Action | Owner | Due Date | Ticket |
|--------|-------|----------|--------|
| [Preventive fix] | @engineer | YYYY-MM-DD | #XXX |
| [Detection improvement] | @engineer | YYYY-MM-DD | #XXX |
```

---

## Escalation

| Condition | Escalate To |
|-----------|-------------|
| P1 unresolved after 15 minutes | Engineering Lead (call/page) |
| Data loss confirmed | Engineering Lead + CTO immediately |
| AWS infrastructure failure | AWS Support (Business/Enterprise) |
| Security breach suspected | Engineering Lead + CTO + Security team immediately |
