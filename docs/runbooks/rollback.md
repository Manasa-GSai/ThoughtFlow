# Rollback Runbook

**Service:** ThoughtFlow API  
**Platform:** AWS App Runner (ECR source)  
**Region:** `us-east-1`

> **Review reminder:** Test the rollback script in staging after every major infrastructure change.
> Last reviewed: 2026-08-28

---

## Overview

This runbook covers three rollback scenarios:

1. **Automatic rollback** — App Runner health-check failure triggers an automatic deployment
   reversal.
2. **Manual application rollback** — An engineer rolls back to a previous container image using
   the CLI script.
3. **Database migration rollback** — Reversing a schema change that introduced a regression.

Always prefer rolling back the application first; database migration rollbacks are riskier and
require additional coordination.

---

## Scenario 1 — Automatic Rollback (Health Check Failure)

### How it works

App Runner runs a health check (HTTP GET `/health`) against every new revision during
the deployment. If the health check does not return HTTP 200 within the configured
timeout (60-second grace period, 10-second interval, 3 consecutive failures), App Runner
automatically rolls back to the previous revision and marks the operation as
`ROLLBACK_SUCCEEDED`.

You do not need to take any manual action for this scenario. The platform handles it.

### Verifying automatic rollback occurred

```bash
SERVICE_ARN=$(aws apprunner list-services \
  --query "ServiceSummaryList[?ServiceName=='thoughtflow-production-api'].ServiceArn" \
  --output text)

aws apprunner list-operations \
  --service-arn "${SERVICE_ARN}" \
  --query 'OperationSummaryList[0].{Status:Status,Type:Type,StartedAt:StartedAt}' \
  --output table
```

Expected output after automatic rollback:
```
------------------------------------------------------
|               DescribeOperation                    |
+------------+------------------+--------------------+
|  Status    |  Type            |  StartedAt         |
+------------+------------------+--------------------+
|  ROLLBACK_ |  UPDATE_SERVICE  |  2026-08-28T...    |
|  SUCCEEDED |                  |                    |
+------------+------------------+--------------------+
```

### After automatic rollback

1. Confirm the service is healthy:
   ```bash
   curl -sf https://api.thoughtflow.app/health | jq .
   # Expected: "status": "healthy"
   ```
2. Open a post-incident investigation ticket — automatic rollbacks indicate the deployment
   broke the health check and must be investigated before retrying.
3. Check application logs to understand the failure:
   ```bash
   aws logs filter-log-events \
     --log-group-name /aws/apprunner/thoughtflow-production-api \
     --start-time $(date -u -d '30 minutes ago' +%s000) \
     --filter-pattern '"ERROR"' \
     --query 'events[*].message' \
     --output text | head -50
   ```

---

## Scenario 2 — Manual Application Rollback

Use this when the automatic rollback did not trigger (the health check passed but the
application is behaving incorrectly) or when you need to roll back to a specific earlier version.

### Step 1 — Identify the target image tag

```bash
# List the last 10 images deployed to ECR, sorted by push date
aws ecr describe-images \
  --repository-name thoughtflow-api \
  --query 'sort_by(imageDetails, &imagePushedAt)[-10:].{Tag:imageTags[0],Pushed:imagePushedAt}' \
  --output table
```

Cross-reference the image tag (git SHA) with the Git log to pick the last known-good commit:

```bash
# In the repository
git log --oneline -10
```

Record the target `IMAGE_TAG` (e.g., `a1b2c3d`).

### Step 2 — Run the rollback script

The repository provides a rollback script at `scripts/rollback.sh`:

```bash
# From the repository root
./scripts/rollback.sh \
  "$(aws apprunner list-services \
    --query "ServiceSummaryList[?ServiceName=='thoughtflow-production-api'].ServiceArn" \
    --output text)" \
  "<IMAGE_TAG>"
```

Example:
```bash
./scripts/rollback.sh \
  "arn:aws:apprunner:us-east-1:123456789012:service/thoughtflow-production-api/abc123" \
  "a1b2c3d"
```

Expected output:
```
Rolling back to: 123456789012.dkr.ecr.us-east-1.amazonaws.com/thoughtflow-api:a1b2c3d
Waiting for rollback to complete...
Status: OPERATION_IN_PROGRESS - waiting... (1/30)
...
Status: RUNNING - waiting... (4/30)
Rollback successful - service is running
```

### Step 3 — Verify the rollback

```bash
# Confirm the health endpoint returns the previous version
curl -sf https://api.thoughtflow.app/health | jq '{status,version}'
# Expected: version should match the target IMAGE_TAG
```

Check the Operations Dashboard (`https://monitoring.thoughtflow.internal/d/ops`) to confirm
error rates and latency return to baseline levels within 5 minutes of the rollback completing.

### Rollback failed — OPERATION_FAILED

If the rollback script reports `OPERATION_FAILED`:

1. Check if the target image still exists in ECR:
   ```bash
   aws ecr batch-get-image \
     --repository-name thoughtflow-api \
     --image-ids imageTag=<IMAGE_TAG> \
     --query 'images[0].imageId'
   ```
   If the image was deleted (ECR lifecycle policy), you must identify an older image tag or
   rebuild from the target commit.

2. Verify the App Runner service role has `ecr:GetDownloadUrlForLayer` permission.

3. If the service is in `OPERATION_FAILED` state and cannot accept updates, contact AWS
   Support and escalate to Engineering Lead.

---

## Scenario 3 — Database Migration Rollback

### When to use

Use this only if:
- A recently deployed schema migration introduced a data integrity issue or broke queries.
- You have confirmed the application rollback alone is insufficient.

> **Warning:** Rolling back a migration that modified or deleted data may result in data loss.
> Always involve the Engineering Lead before running a migration rollback in production.

### Prerequisites

- The release included a corresponding down-migration script.
- Database backup from before the migration is confirmed healthy (see
  [Database Operations Runbook](./database-operations.md#backup-verification)).

### Step 1 — Retrieve database credentials

```bash
DB_CREDS=$(aws secretsmanager get-secret-value \
  --secret-id thoughtflow/production/db-credentials \
  --query SecretString --output text)
DB_HOST=$(echo "${DB_CREDS}" | jq -r .host)
DB_PORT=$(echo "${DB_CREDS}" | jq -r .port)
DB_NAME=$(echo "${DB_CREDS}" | jq -r .dbname)
DB_USER=$(echo "${DB_CREDS}" | jq -r .username)
DB_PASS=$(echo "${DB_CREDS}" | jq -r .password)
```

### Step 2 — Confirm current migration state

```bash
PGPASSWORD="${DB_PASS}" psql \
  -h "${DB_HOST}" \
  -p "${DB_PORT}" \
  -U "${DB_USER}" \
  -d "${DB_NAME}" \
  -c "SELECT version, name, applied_at FROM schema_migrations ORDER BY applied_at DESC LIMIT 10;"
```

Note the version number of the migration to roll back (e.g., `20260828120000`).

### Step 3 — Scale the application to zero (prevent writes during rollback)

```bash
# Temporarily set minimum instances to 0 to stop application traffic
# WARNING: this causes a service interruption
aws apprunner update-service \
  --service-arn "${SERVICE_ARN}" \
  --instance-configuration '{"Cpu":"1024","Memory":"2048"}' \
  --auto-scaling-configuration-arn arn:aws:apprunner:us-east-1:${AWS_ACCOUNT_ID}:autoscalingconfiguration/thoughtflow-zero/1/...
# Alternative: update DNS to point to a maintenance page via Route 53
```

> **Preferred approach:** Use Route 53 to point the API domain to a maintenance-mode
> App Runner service that returns HTTP 503 with a JSON error body. This avoids a hard outage
> but stops all writes. Coordinate with the product team before doing this.

### Step 4 — Run the down-migration

```bash
# The down-migration script should exist at src/db/migrations/<version>_down.sql
PGPASSWORD="${DB_PASS}" psql \
  -h "${DB_HOST}" \
  -p "${DB_PORT}" \
  -U "${DB_USER}" \
  -d "${DB_NAME}" \
  -f "src/db/migrations/${MIGRATION_VERSION}_down.sql"
```

Expected output:
```
ALTER TABLE
DELETE 0
-- (no errors)
```

### Step 5 — Verify schema state

```bash
PGPASSWORD="${DB_PASS}" psql \
  -h "${DB_HOST}" \
  -p "${DB_PORT}" \
  -U "${DB_USER}" \
  -d "${DB_NAME}" \
  -c "\d+ thoughts"
# Confirm the schema matches the pre-migration state
```

### Step 6 — Redeploy the previous application version

Follow Scenario 2 to deploy the application image that is compatible with the rolled-back schema.

### Step 7 — Restore traffic

Re-enable normal routing and verify the application health endpoint.

---

## Verification Checklist Post-Rollback

Run these checks after any rollback to confirm the system is stable:

- [ ] `curl -sf https://api.thoughtflow.app/health | jq .` returns `"status": "healthy"`
- [ ] Operations Dashboard shows error rate < 1% over the last 5 minutes
- [ ] No critical Prometheus alerts firing
- [ ] A voice capture successfully transcribes end-to-end (functional smoke test)
- [ ] Incident ticket created with timeline, root cause, and follow-up actions

---

## Escalation

| Condition | Escalate To |
|-----------|-------------|
| Rollback fails or OPERATION_FAILED | Engineering Lead |
| Migration rollback required | Engineering Lead must approve before execution |
| Data loss confirmed or suspected | Engineering Lead + CTO immediately |
| AWS App Runner service unresponsive | AWS Support + Engineering Lead |
