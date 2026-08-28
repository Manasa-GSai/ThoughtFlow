# ThoughtFlow Operational Runbooks

This directory contains operational runbooks for the ThoughtFlow production environment.
All on-call engineers should be familiar with these procedures before joining the rotation.

> **Review cadence:** Runbooks must be reviewed and updated whenever infrastructure changes.
> Schedule a quarterly review (add to the team calendar) to verify all commands still work
> in staging before the next on-call cycle.

## Runbooks

| Runbook | Description | Last Updated |
|---------|-------------|--------------|
| [Deployment](./deployment.md) | Production deployment procedure, pre/post-deployment checklists, and rollback triggers | 2026-08-28 |
| [Rollback](./rollback.md) | Automatic and manual rollback, database migration rollback | 2026-08-28 |
| [Database Operations](./database-operations.md) | Backup verification, PITR, read-replica failover, connection pool troubleshooting | 2026-08-28 |
| [Incident Response](./incident-response.md) | Severity classification, escalation paths, communication templates, post-incident review | 2026-08-28 |
| [External API Failures](./external-api-failures.md) | Whisper outage, Claude outage, Stripe outage procedures | 2026-08-28 |
| [Scaling](./scaling.md) | Manual scaling commands, autoscaling config, database vertical scaling, cost implications | 2026-08-28 |

## Quick Reference — Severity Matrix

| Severity | Definition | Response Time | Primary Contact |
|----------|------------|---------------|-----------------|
| P1 — Critical | Production down or data loss | 15 minutes | On-call engineer + engineering lead |
| P2 — Major | Degraded service, >20% error rate | 30 minutes | On-call engineer |
| P3 — Minor | Elevated errors, no user impact | 4 hours | Next business day |
| P4 — Low | Cosmetic, informational | Next sprint | Ticket queue |

## Alert-to-Runbook Mapping

| Alert Rule | Severity | Runbook Section |
|------------|----------|-----------------|
| `HighHttpErrorRate` | P1 | [Incident Response — High Error Rate](./incident-response.md#high-http-error-rate) |
| `HealthCheckFailing` | P1 | [Incident Response — Health Check](./incident-response.md#health-check-failing) |
| `WhisperApiHighErrorRate` | P1 | [External API Failures — Whisper Outage](./external-api-failures.md#whisper-api-outage) |
| `HighNonAiP95Latency` | P2 | [Incident Response — High Latency](./incident-response.md#high-latency) |
| Database connections >80% | P2 | [Database Operations — Connection Pool](./database-operations.md#connection-pool-troubleshooting) |

## Environment Reference

| Environment | API URL | AWS Region | App Runner Service |
|-------------|---------|------------|--------------------|
| Production | `https://api.thoughtflow.app` | `us-east-1` | `thoughtflow-production-api` |
| Staging | `https://api-staging.thoughtflow.app` | `us-east-1` | `thoughtflow-staging-api` |
| Dev | `http://localhost:3000` | N/A | N/A |

## Accessing Credentials

**Never store credentials in runbook files.** Retrieve secrets at incident time:

```bash
# Database credentials
aws secretsmanager get-secret-value \
  --secret-id thoughtflow/production/db-credentials \
  --query SecretString --output text | jq .

# API keys (Whisper, Claude, Stripe)
aws secretsmanager get-secret-value \
  --secret-id thoughtflow/production/api-keys \
  --query SecretString --output text | jq .
```

## Monitoring Dashboards

- **Operations Dashboard:** `https://monitoring.thoughtflow.internal/d/ops`
- **AI Dashboard:** `https://monitoring.thoughtflow.internal/d/ai-apis`
- **Business Dashboard:** `https://monitoring.thoughtflow.internal/d/business`
- **AWS App Runner Console:** `https://console.aws.amazon.com/apprunner/home?region=us-east-1`
- **RDS Console:** `https://console.aws.amazon.com/rds/home?region=us-east-1`
- **OpenAI Status:** `https://status.openai.com`
- **Anthropic Status:** `https://status.anthropic.com`
