# Deployment Runbook

**Service:** ThoughtFlow API  
**Platform:** AWS App Runner (ECR source)  
**Region:** `us-east-1`

> **Review reminder:** Verify these steps in staging after any infrastructure change.
> Last reviewed: 2026-08-28

---

## Overview

Deployments to production follow a zero-downtime rolling strategy via AWS App Runner.
The CI/CD pipeline (GitHub Actions) handles automated builds, security scans, and staging
smoke tests. Manual approval is required before the pipeline promotes to production.

The normal path is fully automated via the CI/CD pipeline. This runbook covers the
manual deployment path (used for hotfixes or when the pipeline is unavailable) and
the post-deployment verification steps that the on-call engineer must confirm
after every production release.

---

## Prerequisites

- AWS CLI v2 installed and configured: `aws sts get-caller-identity` must succeed
- IAM role with `apprunner:*` and `ecr:*` permissions (use the `thoughtflow-deployer` role)
- Access to the GitHub repository for checking commit history
- Access to the Operations Dashboard: `https://monitoring.thoughtflow.internal/d/ops`

Assume the deploy role if not already active:

```bash
aws sts assume-role \
  --role-arn arn:aws:iam::$(aws sts get-caller-identity --query Account --output text):role/thoughtflow-deployer \
  --role-session-name deploy-session \
  --query 'Credentials.[AccessKeyId,SecretAccessKey,SessionToken]' \
  --output text
```

---

## Pre-Deployment Checklist

Complete every item before triggering a production deployment.

- [ ] **Staging smoke tests passed.** Confirm the latest CI run for `main` shows green on the
  `smoke-tests-staging` job in GitHub Actions.
- [ ] **No active incidents.** Check `https://monitoring.thoughtflow.internal/d/ops` — all alert
  rules should be in the green state. Never deploy into an ongoing incident.
- [ ] **Database migrations reviewed.** If the release includes schema changes, confirm:
  - Migrations are backwards-compatible (old code can run against the new schema).
  - A rollback migration exists for every forward migration.
  - Run the migration on staging first and verify the staging app starts cleanly.
- [ ] **Secrets updated if required.** If new environment variables or API keys were introduced,
  confirm they are already present in AWS Secrets Manager under
  `thoughtflow/production/api-keys` before deploying.
- [ ] **Deployment window.** Production deployments should target low-traffic windows
  (weekdays 10:00–11:00 UTC or 14:00–15:00 UTC). Avoid Friday afternoons and peak
  hours (07:00–09:00 UTC and 18:00–21:00 UTC).
- [ ] **On-call engineer notified.** Confirm the current on-call engineer is aware of the
  deployment and is monitoring dashboards.

---

## Deployment Steps (CI/CD Pipeline — Normal Path)

The pipeline deploys automatically after the manual approval gate is clicked.

1. **Trigger:** Merge the feature branch into `main`. The GitHub Actions workflow
   `deploy.yml` starts automatically.

2. **Build and test stage** (automated, ~3 minutes):
   ```
   Build Docker image
   Run unit tests
   Run Trivy vulnerability scan
   Push image to ECR with tag: <git-sha>
   ```

3. **Staging deployment** (automated, ~5 minutes):
   ```
   Deploy image to thoughtflow-staging-api
   Run smoke tests against https://api-staging.thoughtflow.app/health
   ```

4. **Manual approval gate:**
   - Navigate to the GitHub Actions run for this commit.
   - Confirm smoke tests passed.
   - Click **Review deployments → Approve** for the `production` environment.

5. **Production deployment** (automated after approval, ~5 minutes):
   ```
   Deploy image to thoughtflow-production-api
   Wait for RUNNING status
   Run post-deployment verification (see below)
   ```

6. **Verify the pipeline completed:**
   ```bash
   aws apprunner describe-service \
     --service-arn $(aws apprunner list-services \
       --query "ServiceSummaryList[?ServiceName=='thoughtflow-production-api'].ServiceArn" \
       --output text) \
     --query 'Service.Status' --output text
   # Expected: RUNNING
   ```

---

## Manual Deployment (Hotfix Path)

Use this path only when the CI/CD pipeline is unavailable or for emergency hotfixes
that cannot wait for the pipeline.

### Step 1 — Build and push the image

```bash
# Set variables
export AWS_REGION="us-east-1"
export AWS_ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)
export IMAGE_TAG=$(git rev-parse --short HEAD)
export REGISTRY="${AWS_ACCOUNT_ID}.dkr.ecr.${AWS_REGION}.amazonaws.com"
export IMAGE="${REGISTRY}/thoughtflow-api:${IMAGE_TAG}"

# Authenticate to ECR
aws ecr get-login-password --region "${AWS_REGION}" | \
  docker login --username AWS --password-stdin "${REGISTRY}"

# Build and push
docker build -t "${IMAGE}" .
docker push "${IMAGE}"

echo "Image pushed: ${IMAGE}"
```

### Step 2 — Retrieve the App Runner service ARN

```bash
SERVICE_ARN=$(aws apprunner list-services \
  --query "ServiceSummaryList[?ServiceName=='thoughtflow-production-api'].ServiceArn" \
  --output text)
echo "Service ARN: ${SERVICE_ARN}"
```

### Step 3 — Deploy to App Runner

```bash
aws apprunner update-service \
  --service-arn "${SERVICE_ARN}" \
  --source-configuration "{
    \"ImageRepository\": {
      \"ImageIdentifier\": \"${IMAGE}\",
      \"ImageRepositoryType\": \"ECR\",
      \"ImageConfiguration\": {
        \"Port\": \"3000\"
      }
    },
    \"AutoDeploymentsEnabled\": false
  }"
```

### Step 4 — Wait for RUNNING status

```bash
echo "Waiting for deployment to complete..."
for i in $(seq 1 30); do
  STATUS=$(aws apprunner describe-service \
    --service-arn "${SERVICE_ARN}" \
    --query 'Service.Status' --output text)
  echo "[$(date -u +%H:%M:%S)] Status: ${STATUS} (attempt ${i}/30)"
  if [ "${STATUS}" = "RUNNING" ]; then
    echo "Deployment successful."
    break
  elif [ "${STATUS}" = "OPERATION_FAILED" ]; then
    echo "Deployment FAILED. Initiating rollback — see rollback runbook."
    exit 1
  fi
  sleep 20
done
```

### Step 5 — Run database migrations (if applicable)

If this release includes schema migrations, run them after the service is healthy:

```bash
# Connect to the database via bastion or ECS task (no direct public access)
# Retrieve credentials from Secrets Manager
DB_CREDS=$(aws secretsmanager get-secret-value \
  --secret-id thoughtflow/production/db-credentials \
  --query SecretString --output text)
DB_HOST=$(echo "${DB_CREDS}" | jq -r .host)
DB_USER=$(echo "${DB_CREDS}" | jq -r .username)
DB_PASS=$(echo "${DB_CREDS}" | jq -r .password)
DB_NAME=$(echo "${DB_CREDS}" | jq -r .dbname)

# Run migrations using the API container (avoid installing psql locally)
aws apprunner execute-command \
  --service-arn "${SERVICE_ARN}" \
  --command "node -e \"require('./src/db/migrate').runMigrations()\""
# Expected output: Migration complete — N migrations applied.
```

---

## Post-Deployment Verification

Run these checks within 10 minutes of every production deployment. If any check fails,
evaluate whether to rollback immediately (see [Rollback Criteria](#rollback-criteria)).

### 1 — Health endpoint

```bash
curl -sf https://api.thoughtflow.app/health | jq .
```

Expected response (HTTP 200):
```json
{
  "status": "healthy",
  "version": "<new-git-sha>",
  "dependencies": {
    "database": "ok",
    "redis": "ok"
  }
}
```

### 2 — Error rate

Check the Operations Dashboard for the 5-minute error rate.
**Pass criterion:** HTTP 5xx rate is below 1% (alert threshold is 5%).

```bash
# Prometheus query (if CLI access is configured):
curl -s 'http://prometheus.thoughtflow.internal/api/v1/query' \
  --data-urlencode 'query=sum(rate(http_requests_total{status_code=~"5.."}[5m])) / sum(rate(http_requests_total[5m]))' | \
  jq '.data.result[0].value[1]'
# Expected: a value < 0.01 (i.e., less than 1%)
```

### 3 — Response latency

**Pass criterion:** p95 latency for non-AI endpoints is below 300ms (SLO is 200ms; 300ms gives
a brief post-deploy warm-up margin before triggering a rollback).

### 4 — App version confirmation

```bash
curl -sf https://api.thoughtflow.app/health | jq -r .version
# Expected: the git SHA of the deployed commit
```

### 5 — Functional smoke test (manual)

- Open `https://app.thoughtflow.app` in a private browser window.
- Log in with the staging test account (credentials in `thoughtflow/production/smoke-test-user`
  secret — rotate after use).
- Record a short voice note and confirm it transcribes successfully.

---

## Rollback Criteria

Trigger a rollback immediately if any of the following are observed within 30 minutes
of deployment:

| Condition | Threshold | Action |
|-----------|-----------|--------|
| HTTP 5xx error rate | >5% for 2+ minutes | Immediate rollback |
| Health check failing | Any failure | Immediate rollback |
| p95 latency (non-AI) | >2 seconds for 2+ minutes | Immediate rollback |
| Database connection errors | Any NEW errors | Immediate rollback |
| Critical Prometheus alert firing | Any `critical`-severity alert | Immediate rollback |

For rollback procedures, see the [Rollback Runbook](./rollback.md).

---

## Troubleshooting

### Service stuck in `OPERATION_IN_PROGRESS`

App Runner updates have a maximum deploy time of 20 minutes. If the service is stuck
after 20 minutes:

```bash
# Check the last operation status
aws apprunner list-operations \
  --service-arn "${SERVICE_ARN}" \
  --query 'OperationSummaryList[0]'
```

If the operation shows `ROLLBACK_FAILED`, contact AWS support and trigger a manual rollback
using the previous image tag (see Rollback Runbook).

### Image not found in ECR

```bash
# List recent images
aws ecr list-images \
  --repository-name thoughtflow-api \
  --filter tagStatus=TAGGED \
  --query 'imageIds[-10:]'
```

### Secrets not injected at startup

App Runner injects secrets as environment variables at container start. If a new secret
was added but the container does not pick it up:
1. Verify the secret exists: `aws secretsmanager list-secrets --filters Key=name,Values=thoughtflow/production`
2. Confirm the App Runner service configuration references the secret ARN.
3. Restart the service: `aws apprunner update-service --service-arn "${SERVICE_ARN}"` (no-op update triggers restart).

---

## Escalation

| Condition | Escalate To |
|-----------|-------------|
| Deployment failed twice | Engineering Lead |
| Data loss suspected | Engineering Lead + CTO immediately |
| AWS service outage | AWS Support (Business/Enterprise) + Engineering Lead |
