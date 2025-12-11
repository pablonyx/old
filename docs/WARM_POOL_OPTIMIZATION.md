# Warm Pool Optimization & Management

## Overview

This document describes the warm pool optimization improvements implemented to resolve vCPU limit issues and reduce costs.

## Key Changes

### 1. Pool Size Reduction
- **Previous**: 2 idle runners (4 vCPUs)
- **Current**: 1 idle runner (2 vCPUs)
- **Savings**: ~50% reduction in idle capacity costs

### 2. Auto-Termination
- **Max Runner Age**: 20 minutes
- **Benefit**: Prevents long-running stale runners from consuming resources
- **Implementation**: Runners are automatically terminated after 20 minutes regardless of status

### 3. Aggressive Cleanup
- **Interval**: Every 5 minutes (previously 60 seconds)
- **Checks**:
  - Disconnected runners (no WebSocket connection)
  - Stale heartbeats (>90 seconds old)
  - Age violations (>20 minutes)
  - Over-provisioned runners (>1 idle)

## Management Commands

### Check Pool Status
```bash
# Basic status
make runner-pool-status

# Detailed debug info
make runner-pool-debug
```

### Cleanup Operations
```bash
# Run aggressive cleanup (recommended first step)
make runner-pool-cleanup

# Clear entire pool (nuclear option)
make runner-pool-clear

# Refresh pool (clear and repopulate)
make runner-pool-refresh
```

### Manual Scaling
```bash
# Scale to specific size
make runner-pool-scale SIZE=2

# Back to optimized size
make runner-pool-scale SIZE=1
```

## API Endpoints

### Aggressive Cleanup
```bash
curl -X POST https://api.withkeystone.com/api/v1/worker/pool/aggressive-cleanup
```

Performs:
- Disconnected runner cleanup
- Stale runner termination
- Orphaned task recycling
- Over-provisioning removal

### Pool Status
```bash
curl https://api.withkeystone.com/api/v1/worker/pool
```

Returns:
```json
{
  "idle": 1,
  "in_use": 0,
  "total": 1
}
```

## Cost Impact

### Before Optimization
- Warm pool: 2-3 runners × 2 vCPUs = 4-6 vCPUs idle
- No auto-termination = runners could run for hours
- Estimated monthly cost: ~$820

### After Optimization
- Warm pool: 1 runner × 2 vCPUs = 2 vCPUs idle
- 20-minute auto-termination
- Aggressive cleanup every 5 minutes
- Estimated monthly cost: ~$350-470

### Savings: ~$350-470/month (43-57% reduction)

## Troubleshooting

### Studio Stalling
1. Check vCPU usage: `make runner-status`
2. Run aggressive cleanup: `make runner-pool-cleanup`
3. If still stuck, clear pool: `make runner-pool-clear`
4. Refresh pool: `make runner-pool-refresh`

### High vCPU Usage
1. List all runners: `make runner-list`
2. Check for old tasks: Look for tasks >20 minutes old
3. Run cleanup: `make runner-pool-cleanup`
4. Monitor: `make runner-health`

### Redis Issues
```bash
# Check Redis connectivity
make redis-test

# View raw pool data
ssh ec2-user@api.withkeystone.com "docker exec platform-redis-1 redis-cli"
> LLEN warm_pool:idle
> SCARD warm_pool:in_use
> KEYS runner:start_time:*
```

## Monitoring

### CloudWatch Metrics
- ECS Task Count (keystone-cluster)
- vCPU Utilization
- Runner task duration

### Logs
```bash
# API logs (cleanup operations)
ssh ec2-user@api.withkeystone.com "docker logs keystone-api --tail 100" | grep CLEANUP

# Runner logs
make runner-logs-recent | grep -E "(exceeded max age|stale heartbeat|disconnected)"
```

## Future Improvements

1. **Dynamic Scaling**: Scale pool based on load
2. **Predictive Warm-up**: Pre-warm runners before scheduled tests
3. **Regional Distribution**: Multi-region runner pools
4. **Spot Instance Support**: Use spot instances for cost savings
