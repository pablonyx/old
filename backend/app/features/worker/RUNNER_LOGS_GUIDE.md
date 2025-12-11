# Runner Logs Guide

This guide helps you debug common runner issues using the comprehensive logging system.

## Log Format

All runner-related logs use the `[BACKEND_RUNNER_LOGS]` prefix and include:
- Event type
- Session ID (when applicable)
- Correlation ID for tracing requests
- Structured details in key=value format

Example:
```
[BACKEND_RUNNER_LOGS] ECS_TASK_START | session=warm-123 | corr=corr-abcd1234 | cluster=keystone-cluster | vcpu_used=2.5 | vcpu_limit=6.0
```

## Common Debugging Queries

### 1. Track a Complete Session Lifecycle

Find all logs for a specific session:
```bash
grep "session=YOUR_SESSION_ID" app.log | grep "BACKEND_RUNNER_LOGS"
```

Or by correlation ID (tracks across retries):
```bash
grep "corr=YOUR_CORRELATION_ID" app.log | grep "BACKEND_RUNNER_LOGS"
```

### 2. Debug vCPU Limit Issues

Find all vCPU-related events:
```bash
grep "BACKEND_RUNNER_LOGS.*VCPU" app.log
```

Check current vCPU usage patterns:
```bash
grep "BACKEND_RUNNER_LOGS.*ECS_VCPU_CHECK" app.log | tail -20
```

Find sessions that hit vCPU limits:
```bash
grep "BACKEND_RUNNER_LOGS.*ECS_VCPU_LIMIT" app.log
```

### 3. Warm Pool Health

Check pool status over time:
```bash
grep "BACKEND_RUNNER_LOGS.*POOL_STATUS" app.log | tail -50
```

Find pool provisioning failures:
```bash
grep "BACKEND_RUNNER_LOGS.*POOL_PROVISION_FAILED" app.log
```

Track pool lease success rate:
```bash
# Count successful leases
grep "BACKEND_RUNNER_LOGS.*POOL_LEASE_SUCCESS" app.log | wc -l

# Count failed leases
grep "BACKEND_RUNNER_LOGS.*POOL_LEASE_FAILED" app.log | wc -l
```

### 4. ECS Task Lifecycle

Find tasks that failed to start:
```bash
grep "BACKEND_RUNNER_LOGS.*ECS_TASK_FAILED" app.log
```

Track task cleanup operations:
```bash
grep "BACKEND_RUNNER_LOGS.*ECS_TASK_CLEANUP" app.log
```

Find long-running tasks:
```bash
grep "BACKEND_RUNNER_LOGS.*ECS_TASK_STOPPED" app.log | grep -E "duration_seconds=[0-9]{4,}"
```

### 5. Capacity Scaling Events

Monitor scale-up/down decisions:
```bash
grep "BACKEND_RUNNER_LOGS.*CAPACITY_SCALE" app.log | tail -50
```

Find throttling events:
```bash
grep "BACKEND_RUNNER_LOGS.*CAPACITY_THROTTLED" app.log
```

### 6. Session Connection Issues

Find sessions that never connected:
```bash
# Find sessions created but no connect event within reasonable time
for session in $(grep "SESSION_CREATE" app.log | grep -o "session=[^ ]*" | cut -d= -f2 | tail -20); do
    if ! grep -q "SESSION_CONNECT.*session=$session" app.log; then
        echo "No connection for session: $session"
    fi
done
```

### 7. Error Analysis

Group errors by operation:
```bash
grep "BACKEND_RUNNER_LOGS.*ERROR" app.log | grep -o "operation=[^ ]*" | sort | uniq -c | sort -nr
```

Find the most recent errors:
```bash
grep "BACKEND_RUNNER_LOGS.*ERROR" app.log | tail -20
```

## Event Flow for Common Scenarios

### Successful Warm Pool Reuse
1. `POOL_LEASE_ATTEMPT` - Checking for available runners
2. `POOL_LEASE_SUCCESS` - Found and assigned warm runner
3. `SESSION_CREATE` (reused=true)
4. `SESSION_CONNECT` - Client connects
5. `SESSION_HEARTBEAT` - Periodic health checks
6. `SESSION_DISCONNECT` - Client disconnects
7. `POOL_RETURN_START` - Returning to pool
8. `POOL_RETURN_SUCCESS` - Back in pool

### New ECS Task Creation
1. `SESSION_CREATE` (reused=false)
2. `ECS_VCPU_CHECK` - Checking capacity
3. `ECS_TASK_START` - Starting new task
4. `ECS_TASK_RUNNING` - Task is ready
5. `SESSION_CONNECT` - Client connects

### vCPU Limit Hit
1. `ECS_VCPU_CHECK` - High usage detected
2. `ECS_VCPU_LIMIT` - Limit reached
3. `ECS_TASK_CLEANUP` - Attempting to free resources
4. `ECS_TASK_STOPPED` - Old tasks stopped
5. `ECS_TASK_START` - Retry with freed capacity

### Pool Scaling
1. `POOL_STATUS` - Current pool state
2. `CAPACITY_CHECK` - Evaluating needs
3. `CAPACITY_SCALE_UP/DOWN` - Scaling decision
4. `POOL_PROVISION_START` - Creating new runners
5. `POOL_PROVISION_SUCCESS/FAILED` - Provision result
6. `POOL_IDLE_ADD/REMOVE` - Pool adjustment

## Log Aggregation with CloudWatch Insights

### vCPU Usage Analysis
```
fields @timestamp, @message
| filter @message like /BACKEND_RUNNER_LOGS.*ECS_VCPU_CHECK/
| parse @message /vcpu_used=(?<used>[0-9.]+).*vcpu_limit=(?<limit>[0-9.]+).*usage_percent=(?<percent>[0-9.]+)/
| stats avg(used) as avg_vcpu, max(used) as max_vcpu, avg(percent) as avg_usage by bin(5m)
```

### Pool Efficiency
```
fields @timestamp, @message
| filter @message like /BACKEND_RUNNER_LOGS.*POOL_LEASE/
| parse @message /POOL_LEASE_(?<result>SUCCESS|FAILED)/
| stats count() as total, sum(result="SUCCESS") as success, sum(result="FAILED") as failed by bin(1h)
| fields @timestamp, success/total*100 as success_rate
```

### Session Duration Analysis
```
fields @timestamp, @message
| filter @message like /BACKEND_RUNNER_LOGS.*SESSION_/
| parse @message /session=(?<session>[^ ]+).*event=(?<event>[^ ]+)/
| stats earliest(@timestamp) as start, latest(@timestamp) as end by session
| fields session, (end-start)/1000/60 as duration_minutes
| sort duration_minutes desc
```

## Troubleshooting Checklist

When debugging runner issues:

1. **Check vCPU capacity** - Are we hitting limits?
   ```bash
   grep "ECS_VCPU_CHECK" app.log | tail -5
   ```

2. **Check pool health** - Are warm runners available?
   ```bash
   grep "POOL_STATUS" app.log | tail -5
   ```

3. **Check specific session** - What happened to this session?
   ```bash
   grep "session=YOUR_SESSION_ID" app.log | grep "BACKEND_RUNNER_LOGS"
   ```

4. **Check errors** - Any recent failures?
   ```bash
   grep "BACKEND_RUNNER_LOGS.*ERROR" app.log | tail -10
   ```

5. **Check scaling events** - Is the system adapting?
   ```bash
   grep "CAPACITY_SCALE" app.log | tail -10
   ```

## Monitoring Alerts

Set up alerts for:
- `ECS_VCPU_LIMIT` events (capacity issues)
- `POOL_PROVISION_FAILED` events (pool health)
- `ERROR` events with high frequency
- `ECS_TASK_FAILED` events
- Sessions without `SESSION_CONNECT` within 30 seconds of `SESSION_CREATE`

## Performance Metrics

Key metrics to track:
- Pool reuse rate: `POOL_LEASE_SUCCESS` / (`POOL_LEASE_SUCCESS` + `SESSION_CREATE` where reused=false)
- vCPU utilization: Average from `ECS_VCPU_CHECK` events
- Session duration: Time between `SESSION_CREATE` and `SESSION_DISCONNECT`
- Error rate: `ERROR` events per hour
- Scale events: Frequency of `CAPACITY_SCALE_UP/DOWN`
