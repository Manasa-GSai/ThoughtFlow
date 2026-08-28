# Scaling Guide

**Service:** ThoughtFlow API  
**Platform:** AWS App Runner  
**Database:** AWS RDS PostgreSQL 15  
**Cache:** AWS ElastiCache Redis

> **Review reminder:** Verify autoscaling thresholds and instance types after every load test.
> Review cost implications quarterly.  
> Last reviewed: 2026-08-28

---

## Overview

This guide covers how to scale ThoughtFlow infrastructure to handle increased load.
Scaling actions are categorized as:

1. **Horizontal scaling (App Runner)** — Add more API instances for more concurrent requests.
2. **Autoscaling configuration** — Adjust the autoscaling policy to match traffic patterns.
3. **Database vertical scaling** — Upgrade the RDS instance class for more compute or memory.
4. **Redis scaling** — Increase Redis capacity or enable cluster mode.
5. **Cost implications** — Estimated cost impact of each scaling action.

---

## Current Production Configuration

| Component | Current Config | Scaling Range |
|-----------|---------------|---------------|
| App Runner CPU | 1 vCPU per instance | Fixed per instance type |
| App Runner Memory | 2 GB per instance | Fixed per instance type |
| App Runner instances | Min 2, Max 20 | Configured in autoscaling policy |
| RDS instance | `db.t3.medium` (2 vCPU, 4 GB) | Vertical: next class is `db.t3.large` |
| RDS storage | 50 GB, autoscaling to 500 GB | Automatic, no manual action needed |
| Redis node | `cache.t3.medium` (2 vCPU, 3.09 GB) | Vertical: `cache.t3.large` or cluster mode |

---

## Manual Horizontal Scaling (App Runner)

Use when you need to immediately increase the maximum instance count — for example,
ahead of a known traffic event (marketing launch, press coverage).

### Step 1 — Retrieve the current autoscaling configuration

```bash
SERVICE_ARN=$(aws apprunner list-services \
  --query "ServiceSummaryList[?ServiceName=='thoughtflow-production-api'].ServiceArn" \
  --output text)

aws apprunner describe-service \
  --service-arn "${SERVICE_ARN}" \
  --query 'Service.AutoScalingConfigurationSummary'
```

### Step 2 — Create a new autoscaling configuration

```bash
# Example: scale max instances from 20 to 50 for a traffic event
aws apprunner create-auto-scaling-configuration \
  --auto-scaling-configuration-name thoughtflow-production-burst \
  --min-size 4 \
  --max-size 50 \
  --max-concurrency 80

# Note the returned AutoScalingConfigurationArn
BURST_ASC_ARN="arn:aws:apprunner:us-east-1:ACCOUNT_ID:autoscalingconfiguration/thoughtflow-production-burst/1/..."
```

### Step 3 — Apply the new autoscaling configuration

```bash
aws apprunner update-service \
  --service-arn "${SERVICE_ARN}" \
  --auto-scaling-configuration-arn "${BURST_ASC_ARN}"

# Wait for the update to complete
aws apprunner wait service-running --service-arn "${SERVICE_ARN}"
echo "Autoscaling configuration updated."
```

### Step 4 — Verify the change

```bash
aws apprunner describe-service \
  --service-arn "${SERVICE_ARN}" \
  --query 'Service.{Status:Status,AutoScaling:AutoScalingConfigurationSummary}' \
  --output table
```

### Step 5 — Revert after the traffic event

After the burst period, revert to the standard configuration to control costs:

```bash
STANDARD_ASC_ARN=$(aws apprunner list-auto-scaling-configurations \
  --auto-scaling-configuration-name thoughtflow-production \
  --query 'AutoScalingConfigurationSummaryList[-1].AutoScalingConfigurationArn' \
  --output text)

aws apprunner update-service \
  --service-arn "${SERVICE_ARN}" \
  --auto-scaling-configuration-arn "${STANDARD_ASC_ARN}"
```

---

## Autoscaling Configuration

App Runner autoscales based on **concurrent requests per instance** (the `max-concurrency` parameter).
The current target is 80 concurrent connections per instance.

### Adjusting the concurrency target

A lower concurrency target = more instances spin up sooner (better latency under load, higher cost).
A higher concurrency target = fewer instances (lower cost, higher per-request latency under load).

```bash
# Example: reduce concurrency target to 50 (more aggressive scale-out)
aws apprunner create-auto-scaling-configuration \
  --auto-scaling-configuration-name thoughtflow-production \
  --min-size 2 \
  --max-size 20 \
  --max-concurrency 50
```

### Terraform-managed configuration (preferred)

For persistent changes, update the Terraform variable rather than the CLI:

```hcl
# infrastructure/environments/production.tfvars
apprunner_min_instances = 2
apprunner_max_instances = 20
```

Then apply:
```bash
cd infrastructure
terraform workspace select production
terraform plan -var-file="environments/production.tfvars"
terraform apply -var-file="environments/production.tfvars"
```

---

## Database Vertical Scaling

### When to scale up the database

Scale up when you observe:
- CPU utilization > 80% for sustained periods (> 15 minutes)
- Memory pressure causing frequent cache eviction
- Slow query times despite index optimization

Check current database metrics:

```bash
# CPU utilization (last hour)
aws cloudwatch get-metric-statistics \
  --namespace AWS/RDS \
  --metric-name CPUUtilization \
  --dimensions Name=DBInstanceIdentifier,Value=thoughtflow-production-db \
  --start-time $(date -u -d '1 hour ago' --iso-8601=seconds) \
  --end-time $(date -u --iso-8601=seconds) \
  --period 300 \
  --statistics Average \
  --query 'Datapoints[*].{Time:Timestamp,CPU:Average}' \
  --output table

# Free memory (last hour)
aws cloudwatch get-metric-statistics \
  --namespace AWS/RDS \
  --metric-name FreeableMemory \
  --dimensions Name=DBInstanceIdentifier,Value=thoughtflow-production-db \
  --start-time $(date -u -d '1 hour ago' --iso-8601=seconds) \
  --end-time $(date -u --iso-8601=seconds) \
  --period 300 \
  --statistics Average \
  --query 'Datapoints[*].{Time:Timestamp,FreeMemMB:Average}' \
  --output table
```

### Instance class upgrade path

| Current | Upgrade To | vCPU | RAM | Approx. Cost/month |
|---------|-----------|------|-----|-------------------|
| `db.t3.medium` | `db.t3.large` | 2→2 | 4→8 GB | ~$80 → ~$160 |
| `db.t3.large` | `db.r6g.large` | 2→2 | 8→16 GB | ~$160 → ~$220 |
| `db.r6g.large` | `db.r6g.xlarge` | 2→4 | 16→32 GB | ~$220 → ~$440 |

### Scaling the RDS instance class

> **Downtime warning:** Changing the instance class requires a reboot. For Multi-AZ
> deployments, the failover standby is upgraded first, then the primary fails over — total
> downtime is typically 30–60 seconds. Always schedule during a low-traffic window.

```bash
# Recommended: apply during the next maintenance window (avoids immediate restart)
aws rds modify-db-instance \
  --db-instance-identifier thoughtflow-production-db \
  --db-instance-class db.t3.large \
  --no-apply-immediately

# To apply immediately (causes immediate reboot — use only in emergencies)
aws rds modify-db-instance \
  --db-instance-identifier thoughtflow-production-db \
  --db-instance-class db.t3.large \
  --apply-immediately
```

Monitor the modification progress:
```bash
aws rds describe-db-instances \
  --db-instance-identifier thoughtflow-production-db \
  --query 'DBInstances[0].{Status:DBInstanceStatus,Class:DBInstanceClass,PendingValues:PendingModifiedValues}' \
  --output table
```

After the modification completes, update the Terraform state:
```bash
cd infrastructure
terraform import \
  module.database.aws_db_instance.main \
  thoughtflow-production-db
terraform plan -var-file="environments/production.tfvars"
# Confirm no unexpected diff, then apply
```

---

## Redis Scaling

### When to scale Redis

Scale Redis when:
- Memory utilization > 70% (`CurrItems` growing without eviction)
- Cache hit rate drops below 90% (`CacheHits / (CacheHits + CacheMisses)`)
- Latency exceeds 1ms for simple GET/SET operations

Check Redis metrics:

```bash
# Memory utilization
aws cloudwatch get-metric-statistics \
  --namespace AWS/ElastiCache \
  --metric-name DatabaseMemoryUsagePercentage \
  --dimensions Name=CacheClusterId,Value=thoughtflow-production-redis \
  --start-time $(date -u -d '1 hour ago' --iso-8601=seconds) \
  --end-time $(date -u --iso-8601=seconds) \
  --period 300 \
  --statistics Average \
  --output table

# Cache hit rate
aws cloudwatch get-metric-statistics \
  --namespace AWS/ElastiCache \
  --metric-name CacheHitRate \
  --dimensions Name=CacheClusterId,Value=thoughtflow-production-redis \
  --start-time $(date -u -d '1 hour ago' --iso-8601=seconds) \
  --end-time $(date -u --iso-8601=seconds) \
  --period 300 \
  --statistics Average \
  --output table
```

### Option 1 — Vertical scaling (node type upgrade)

> **Downtime warning:** Changing the ElastiCache node type requires a replacement, which
> causes a brief cache flush. The application will experience a cold cache until entries
> repopulate (~5 minutes). Redis session tokens will be lost — users will need to
> re-authenticate. Schedule during low-traffic hours.

```bash
aws elasticache modify-cache-cluster \
  --cache-cluster-id thoughtflow-production-redis \
  --cache-node-type cache.t3.large \
  --apply-immediately
```

### Option 2 — Enable cluster mode (horizontal scaling)

Enable cluster mode when a single Redis node is insufficient for sustained load
(typically > 25K concurrent users). Cluster mode shards data across multiple nodes.

> This requires an application-side change to use `ioredis` cluster mode client.
> Coordinate with the engineering team before enabling cluster mode.

```bash
# Create a new cluster-mode-enabled replication group
aws elasticache create-replication-group \
  --replication-group-id thoughtflow-production-redis-cluster \
  --replication-group-description "ThoughtFlow production Redis cluster" \
  --num-node-groups 3 \
  --replicas-per-node-group 1 \
  --cache-node-type cache.t3.medium \
  --engine redis \
  --engine-version 7.0 \
  --at-rest-encryption-enabled \
  --transit-encryption-enabled

# After creation, update the REDIS_URL secret in Secrets Manager
```

---

## Storage Scaling

RDS storage autoscaling is enabled (50 GB starting, autoscales to 500 GB). No manual
action is required for storage scaling under normal conditions.

Monitor storage usage:
```bash
aws cloudwatch get-metric-statistics \
  --namespace AWS/RDS \
  --metric-name FreeStorageSpace \
  --dimensions Name=DBInstanceIdentifier,Value=thoughtflow-production-db \
  --start-time $(date -u -d '7 days ago' --iso-8601=seconds) \
  --end-time $(date -u --iso-8601=seconds) \
  --period 3600 \
  --statistics Minimum \
  --query 'sort_by(Datapoints, &Timestamp)[-5:].{Time:Timestamp,FreeGB:Minimum}' \
  --output table
```

If free storage drops below 10 GB and autoscaling is not triggering, manually expand:
```bash
aws rds modify-db-instance \
  --db-instance-identifier thoughtflow-production-db \
  --allocated-storage 200 \
  --apply-immediately
```

---

## Cost Implications

### App Runner cost model

App Runner bills for vCPU and memory per active instance-second.
| Instances | vCPU | Memory | Approx. Cost/month |
|-----------|------|--------|-------------------|
| 2 (minimum) | 2 vCPU total | 4 GB total | ~$130 |
| 5 (moderate load) | 5 vCPU total | 10 GB total | ~$325 |
| 20 (peak) | 20 vCPU total | 40 GB total | ~$1,300 |

> App Runner paused instances (0 requests) cost approximately $0.005/GB/hour for provisioned
> memory. The minimum of 2 instances means there is always a baseline cost.

### Per-user AI cost model

At current pricing (2026-08-28), with 15 captures/day averaging 30 seconds each:

| Component | Rate | Per-user/day | Per-user/month |
|-----------|------|-------------|----------------|
| OpenAI Whisper | $0.006/minute | $0.045 | $1.35 |
| Anthropic Claude Haiku | ~$0.00025/request | $0.00375 | $0.11 |
| **Total AI cost** | | **$0.049** | **$1.46** |

The per-user AI cost ceiling is $2.00/month (defined in the architecture). Current
headroom: $0.54/user/month for infrastructure overhead.

### Cost alert

The `AICostSpike` alert fires when daily AI costs exceed 150% of the 30-day average.
If this alert fires:
1. Check for abusive usage patterns (high capture count per user).
2. Review the AI Dashboard: `https://monitoring.thoughtflow.internal/d/ai-apis`
3. Consider applying per-user rate limits at the API gateway level.

---

## Escalation

| Condition | Escalate To |
|-----------|-------------|
| RDS scale-up needed during an active incident | Engineering Lead (approves immediate apply) |
| Database storage approaching maximum (500 GB) | Engineering Lead + Infrastructure team |
| Monthly AI costs exceeding $2.00/user | Engineering Lead + Product/Finance |
| Redis cluster mode transition needed | Engineering Lead (requires code change) |
