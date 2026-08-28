# Database Operations Runbook

**Database:** AWS RDS PostgreSQL 15  
**Region:** `us-east-1`  
**Instances:** `thoughtflow-production-db` (primary), `thoughtflow-production-db-replica` (read replica)  
**Connection Pooler:** AWS RDS Proxy (PgBouncer-equivalent, managed)

> **Review reminder:** Verify backup retention and PITR settings after every Terraform change
> to the database module.  
> Last reviewed: 2026-08-28

---

## Overview

This runbook covers four database operation scenarios:

1. **Backup verification** — Confirming automated backups are healthy and restorable.
2. **Point-in-time recovery (PITR)** — Restoring the database to a specific timestamp.
3. **Read replica failover** — Promoting the read replica to primary when the primary fails.
4. **Connection pool troubleshooting** — Diagnosing and resolving connection exhaustion.

---

## Prerequisites

- AWS CLI v2 configured with access to `rds:*`, `secretsmanager:GetSecretValue`
- `psql` installed locally or access to the bastion host
- Database credentials stored in AWS Secrets Manager at `thoughtflow/production/db-credentials`

Retrieve credentials:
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

> **Security note:** Do not export `DB_PASS` to your shell history. Either use a subshell or
> pass the variable inline: `PGPASSWORD="${DB_PASS}" psql ...`

---

## Backup Verification

### Automated backup schedule

RDS automated backups run daily during the configured backup window (01:00–03:00 UTC).
Backups are retained for 30 days. Point-in-time recovery is enabled.

### Step 1 — List available backups

```bash
aws rds describe-db-snapshots \
  --db-instance-identifier thoughtflow-production-db \
  --snapshot-type automated \
  --query 'DBSnapshots[*].{Id:DBSnapshotIdentifier,Status:Status,Created:SnapshotCreateTime,Size:AllocatedStorage}' \
  --output table
```

Expected output: At least one snapshot per day for the past 30 days, all with `Status: available`.

Snapshot naming pattern: `rds:thoughtflow-production-db-YYYY-MM-DD-HH-mm`

### Step 2 — Verify backup integrity (restore to a test instance)

Run this procedure monthly and before any major schema migration.

```bash
# 1. Identify the snapshot to test
SNAPSHOT_ID="rds:thoughtflow-production-db-$(date -u -d 'yesterday' +%Y-%m-%d)-01-00"

# 2. Restore to a temporary test instance
aws rds restore-db-instance-from-db-snapshot \
  --db-instance-identifier thoughtflow-backup-test \
  --db-snapshot-identifier "${SNAPSHOT_ID}" \
  --db-instance-class db.t3.micro \
  --no-multi-az \
  --no-publicly-accessible \
  --vpc-security-group-ids sg-XXXXXXXXXX \
  --db-subnet-group-name thoughtflow-production-db-subnet-group

# 3. Wait for the test instance to become available (~10 minutes)
aws rds wait db-instance-available \
  --db-instance-identifier thoughtflow-backup-test

# 4. Connect and verify row counts
TEST_HOST=$(aws rds describe-db-instances \
  --db-instance-identifier thoughtflow-backup-test \
  --query 'DBInstances[0].Endpoint.Address' --output text)

PGPASSWORD="${DB_PASS}" psql \
  -h "${TEST_HOST}" -p 5432 -U "${DB_USER}" -d "${DB_NAME}" \
  -c "SELECT 'users' AS table, COUNT(*) FROM users
      UNION ALL SELECT 'thoughts', COUNT(*) FROM thoughts
      UNION ALL SELECT 'schema_migrations', COUNT(*) FROM schema_migrations;"

# 5. Delete the test instance immediately after verification
aws rds delete-db-instance \
  --db-instance-identifier thoughtflow-backup-test \
  --skip-final-snapshot
```

Expected verification output:
```
  table   |  count
----------+---------
 users    |  14523
 thoughts |  87210
 schema_migrations | 23
```

Record the counts and compare with the previous verification. A significant drop indicates
a backup issue — escalate immediately.

---

## Point-in-Time Recovery (PITR)

### When to use

PITR restores the database to any second within the retention window (last 30 days).
Use PITR when:
- A destructive query (accidental DELETE or UPDATE) corrupted data.
- A bad migration ran and a down-migration is unavailable.

> **Warning:** PITR creates a **new** RDS instance. You must update the application's
> database endpoint to point to the new instance. Coordinate with Engineering Lead.
> Plan for 30–90 minutes of total downtime including the restore and traffic cut-over.

### Step 1 — Identify the recovery point

Determine the timestamp (UTC) just before the incident occurred. Use CloudWatch logs
to find the exact time of the problematic query:

```bash
aws logs filter-log-events \
  --log-group-name /aws/rds/instance/thoughtflow-production-db/postgresql \
  --start-time $(date -u -d '2 hours ago' +%s000) \
  --filter-pattern '"ERROR"' \
  --query 'events[*].{Time:timestamp,Msg:message}' \
  --output table
```

Record the target timestamp: e.g., `2026-08-28T14:30:00Z` (one minute before the incident).

### Step 2 — Restore to a new instance

```bash
RESTORE_TIME="2026-08-28T14:30:00Z"  # Replace with actual recovery point

aws rds restore-db-instance-to-point-in-time \
  --source-db-instance-identifier thoughtflow-production-db \
  --target-db-instance-identifier thoughtflow-production-pitr \
  --restore-time "${RESTORE_TIME}" \
  --db-instance-class db.t3.medium \
  --no-publicly-accessible \
  --vpc-security-group-ids sg-XXXXXXXXXX \
  --db-subnet-group-name thoughtflow-production-db-subnet-group
```

### Step 3 — Wait for the new instance to become available

```bash
echo "Waiting for PITR instance to become available (~15 minutes)..."
aws rds wait db-instance-available \
  --db-instance-identifier thoughtflow-production-pitr

PITR_HOST=$(aws rds describe-db-instances \
  --db-instance-identifier thoughtflow-production-pitr \
  --query 'DBInstances[0].Endpoint.Address' --output text)
echo "PITR host: ${PITR_HOST}"
```

### Step 4 — Verify the restored data

```bash
PGPASSWORD="${DB_PASS}" psql \
  -h "${PITR_HOST}" -p 5432 -U "${DB_USER}" -d "${DB_NAME}" \
  -c "SELECT COUNT(*) FROM thoughts WHERE created_at > NOW() - INTERVAL '24 hours';"
# Confirm the expected row counts for the recovery point
```

### Step 5 — Update the App Runner service to point to the new database

```bash
# Update the DB_HOST secret in Secrets Manager to point to the new instance
aws secretsmanager update-secret \
  --secret-id thoughtflow/production/db-credentials \
  --secret-string "{
    \"host\": \"${PITR_HOST}\",
    \"port\": \"5432\",
    \"dbname\": \"${DB_NAME}\",
    \"username\": \"${DB_USER}\",
    \"password\": \"${DB_PASS}\"
  }"

# Force an App Runner service restart to pick up the new secret
aws apprunner update-service \
  --service-arn "${SERVICE_ARN}"

# Wait for RUNNING status
aws apprunner wait service-running \
  --service-arn "${SERVICE_ARN}"
```

### Step 6 — Verify the application is using the restored database

```bash
curl -sf https://api.thoughtflow.app/health | jq .
# Expected: "status": "healthy", "dependencies": { "database": "ok" }
```

### Step 7 — Clean up the old production instance

Only after confirming the application is healthy on the new instance:

```bash
# First create a final snapshot for forensics
aws rds create-db-snapshot \
  --db-instance-identifier thoughtflow-production-db \
  --db-snapshot-identifier thoughtflow-production-db-pre-pitr-$(date +%Y%m%d)

# Then rename the old instance and schedule deletion
aws rds modify-db-instance \
  --db-instance-identifier thoughtflow-production-db \
  --new-db-instance-identifier thoughtflow-production-db-old \
  --apply-immediately

# Delete after 7 days (keeping the final snapshot)
aws rds delete-db-instance \
  --db-instance-identifier thoughtflow-production-db-old \
  --final-db-snapshot-identifier thoughtflow-production-db-final-$(date +%Y%m%d)
```

---

## Read Replica Failover

### When to use

Promote the read replica to primary when:
- The primary RDS instance is in a failed state (`STATUS: failed` or `STATUS: storage-full`).
- AWS announces a maintenance action that will take the primary offline for more than 5 minutes.

> **Multi-AZ note:** If the primary is configured as Multi-AZ (enabled via `multi_az = true`
> in Terraform), AWS automatically fails over to the standby. This runbook applies to the
> **read replica** (a separate instance used for analytics/read scaling), not the Multi-AZ standby.

### Step 1 — Confirm the primary is unavailable

```bash
aws rds describe-db-instances \
  --db-instance-identifier thoughtflow-production-db \
  --query 'DBInstances[0].{Status:DBInstanceStatus,AZ:AvailabilityZone}' \
  --output table

# Check Multi-AZ failover status
aws rds describe-events \
  --source-identifier thoughtflow-production-db \
  --source-type db-instance \
  --duration 60 \
  --query 'Events[*].{Message:Message,Date:Date}' \
  --output table
```

If RDS Multi-AZ has already failed over, the primary endpoint resolves to the new primary.
Verify this before promoting the read replica unnecessarily.

### Step 2 — Promote the read replica

```bash
aws rds promote-read-replica \
  --db-instance-identifier thoughtflow-production-db-replica \
  --backup-retention-period 30

echo "Waiting for read replica promotion to complete (~5 minutes)..."
aws rds wait db-instance-available \
  --db-instance-identifier thoughtflow-production-db-replica
```

Expected output: The replica instance status transitions from `available` (as replica) to
`available` (as standalone primary).

### Step 3 — Update the application connection string

```bash
REPLICA_HOST=$(aws rds describe-db-instances \
  --db-instance-identifier thoughtflow-production-db-replica \
  --query 'DBInstances[0].Endpoint.Address' --output text)

aws secretsmanager update-secret \
  --secret-id thoughtflow/production/db-credentials \
  --secret-string "{
    \"host\": \"${REPLICA_HOST}\",
    \"port\": \"5432\",
    \"dbname\": \"${DB_NAME}\",
    \"username\": \"${DB_USER}\",
    \"password\": \"${DB_PASS}\"
  }"

# Restart App Runner to pick up the updated secret
aws apprunner update-service --service-arn "${SERVICE_ARN}"
aws apprunner wait service-running --service-arn "${SERVICE_ARN}"
```

### Step 4 — Verify health

```bash
curl -sf https://api.thoughtflow.app/health | jq .
```

### Step 5 — Create a new read replica (post-recovery)

After the incident is resolved, create a new read replica from the promoted primary:

```bash
aws rds create-db-instance-read-replica \
  --db-instance-identifier thoughtflow-production-db-new-replica \
  --source-db-instance-identifier thoughtflow-production-db-replica \
  --db-instance-class db.t3.medium \
  --no-publicly-accessible
```

Update Terraform state to reflect the new configuration and avoid drift.

---

## Connection Pool Troubleshooting

### Alert condition

The `DatabaseConnectionsHigh` alert fires when connection pool utilization exceeds 80%
of the maximum allowed connections.

### Step 1 — Check current connection count

```bash
PGPASSWORD="${DB_PASS}" psql \
  -h "${DB_HOST}" -p "${DB_PORT}" -U "${DB_USER}" -d "${DB_NAME}" \
  -c "SELECT COUNT(*) AS active_connections,
             MAX(max_conn) AS max_allowed,
             ROUND(COUNT(*) * 100.0 / MAX(max_conn), 1) AS pct_used
      FROM pg_stat_activity,
           (SELECT setting::int AS max_conn FROM pg_settings WHERE name = 'max_connections') mc
      WHERE state IS NOT NULL;"
```

Expected output under normal load:
```
 active_connections | max_allowed | pct_used
--------------------+-------------+----------
                 42 |         200 |     21.0
```

Alert threshold: 80% (160 connections). Critical: 95% (190 connections).

### Step 2 — Identify connection sources

```bash
PGPASSWORD="${DB_PASS}" psql \
  -h "${DB_HOST}" -p "${DB_PORT}" -U "${DB_USER}" -d "${DB_NAME}" \
  -c "SELECT application_name,
             client_addr,
             state,
             COUNT(*) AS connection_count,
             MAX(now() - state_change) AS longest_idle
      FROM pg_stat_activity
      WHERE state IS NOT NULL
      GROUP BY application_name, client_addr, state
      ORDER BY connection_count DESC;"
```

Look for:
- `idle` connections older than 10 minutes (connection leak in application code)
- `idle in transaction` connections (transaction not committed — check for application bugs)
- Unexpected `client_addr` values (unauthorized access)

### Step 3 — Identify and terminate long-running blocking queries

```bash
PGPASSWORD="${DB_PASS}" psql \
  -h "${DB_HOST}" -p "${DB_PORT}" -U "${DB_USER}" -d "${DB_NAME}" \
  -c "SELECT pid,
             now() - pg_stat_activity.query_start AS duration,
             query,
             state
      FROM pg_stat_activity
      WHERE (now() - pg_stat_activity.query_start) > INTERVAL '5 minutes'
        AND state != 'idle'
      ORDER BY duration DESC;"
```

To terminate a specific long-running query (use sparingly — verify the PID first):

```bash
# Terminate a specific backend (graceful)
PGPASSWORD="${DB_PASS}" psql \
  -h "${DB_HOST}" -p "${DB_PORT}" -U "${DB_USER}" -d "${DB_NAME}" \
  -c "SELECT pg_terminate_backend(<PID>);"
```

### Step 4 — Reduce connection pressure from the application

If the application is leaking connections, increase the RDS Proxy max connection count
(AWS Secrets Manager–based auth, no application restart required):

```bash
aws rds modify-db-proxy \
  --db-proxy-name thoughtflow-production-db-proxy \
  --max-connections-percent 90
```

For immediate relief, scale up App Runner instances to distribute connections:

```bash
# See scaling runbook for full instructions
aws apprunner update-service \
  --service-arn "${SERVICE_ARN}" \
  --auto-scaling-configuration-arn arn:aws:apprunner:us-east-1:${AWS_ACCOUNT_ID}:autoscalingconfiguration/thoughtflow-production/2/...
```

### Step 5 — Check for connection leaks in application logs

```bash
aws logs filter-log-events \
  --log-group-name /aws/apprunner/thoughtflow-production-api \
  --start-time $(date -u -d '30 minutes ago' +%s000) \
  --filter-pattern '"connection"' \
  --query 'events[*].message' \
  --output text | grep -i "error\|timeout\|leak" | head -30
```

---

## Escalation

| Condition | Escalate To |
|-----------|-------------|
| PITR required | Engineering Lead must approve |
| Data loss confirmed | Engineering Lead + CTO immediately |
| Primary instance unrecoverable | Engineering Lead + AWS Support |
| Connection count at 100% | Engineering Lead (application may be fully unavailable) |
