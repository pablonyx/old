# AWS Quota Increase & Runner Pool Improvements

## 1. Check Current AWS Quota

```bash
# Check current Fargate vCPU quota
aws service-quotas get-service-quota \
  --service-code fargate \
  --quota-code L-3032A538 \
  --region us-west-1

# List all Fargate quotas
aws service-quotas list-service-quotas \
  --service-code fargate \
  --region us-west-1
```

## 2. Request Quota Increase

### Via AWS Console (Recommended):
1. Go to AWS Service Quotas: https://console.aws.amazon.com/servicequotas/
2. Search for "Fargate"
3. Find "Fargate On-Demand vCPUs" (L-3032A538)
4. Click "Request quota increase"
5. Recommended new value: **64 vCPUs** (allows ~32 concurrent runners)

### Via AWS CLI:
```bash
aws service-quotas request-service-quota-increase \
  --service-code fargate \
  --quota-code L-3032A538 \
  --desired-value 64 \
  --region us-west-1
```

## 3. Immediate Improvements to Implement

### A. Better Warm Pool Management
Add to `backend/app/features/worker/service.py`:

```python
# Add health check before leasing warm runners
async def _lease_idle() -> Optional[Dict[str, Any]]:
    """Get an idle warm runner with health check."""
    while True:
        task_json = await REDIS.lpop(WARM_IDLE_KEY)
        if not task_json:
            return None

        task = json.loads(task_json)
        session_id = task.get("sessionId")

        # Verify runner is actually connected
        control_conn = await registry.get_connection_info(
            session_id, ConnectionType.CONTROL
        )

        if control_conn:
            # Healthy runner found
            return task
        else:
            # Runner is dead, don't return to pool
            print(f"[WARM POOL] Discarding dead runner {session_id}")
            continue
```

### B. Aggressive Cleanup Task
Add periodic cleanup every 5 minutes:

```python
async def aggressive_cleanup() -> None:
    """Aggressively clean up stale runners every 5 minutes."""
    while True:
        try:
            # Get all tasks from ECS
            ecs_tasks = await list_all_ecs_tasks()

            # Get all active sessions from Redis
            active_sessions = await get_active_sessions_from_redis()

            # Find orphaned tasks
            for task in ecs_tasks:
                session_id = extract_session_id(task)
                if session_id not in active_sessions:
                    # Stop orphaned task
                    await stop_ecs_task(task['taskArn'])
                    print(f"[CLEANUP] Stopped orphaned task {session_id}")

        except Exception as e:
            logger.error(f"Aggressive cleanup error: {e}")

        await asyncio.sleep(300)  # 5 minutes
```

### C. Warm Pool Size Adjustment
Update `backend/app/core/config.py`:

```python
# Reduce warm pool size to conserve vCPUs
WARM_POOL_MIN_SIZE: int = Field(default=1, validation_alias="WARM_POOL_MIN_SIZE")
WARM_POOL_MAX_SIZE: int = Field(default=3, validation_alias="WARM_POOL_MAX_SIZE")
```

### D. Task Timeout
Add automatic task termination after 20 minutes:

```python
# In container_manager.py
def start_runner():
    # ... existing code ...

    # Add auto-stop after 20 minutes
    environment.append({
        'name': 'AUTO_STOP_MINUTES',
        'value': '20'
    })
```

## 4. Monitoring Commands

```bash
# Monitor vCPU usage in real-time
watch -n 10 'aws ecs list-tasks --cluster keystone-cluster --region us-west-1 | jq ".taskArns | length" | xargs -I {} echo "Tasks: {}, vCPUs: $(({}*2))"'

# Check quota request status
aws service-quotas list-requested-service-quota-change-history \
  --service-code fargate \
  --region us-west-1
```

## 5. Cost Optimization

### Current Cost (28 vCPUs):
- 14 tasks × 2 vCPUs × $0.04048/vCPU/hour = **$1.13/hour**
- Monthly: ~$820

### After Optimization:
- Target: 6-8 active tasks (12-16 vCPUs)
- Cost: $0.48-0.65/hour
- Monthly: ~$350-470

### Recommendations:
1. Implement aggressive cleanup (saves ~40%)
2. Reduce warm pool size (saves ~20%)
3. Add task timeouts (saves ~15%)
4. Use spot instances for non-critical runners (saves ~70%)

## 6. Emergency Commands

```bash
# Nuclear option - stop ALL tasks
aws ecs list-tasks --cluster keystone-cluster --region us-west-1 --output json | \
  jq -r '.taskArns[]' | while read task; do \
  aws ecs stop-task --cluster keystone-cluster --task "$task" --region us-west-1; done

# Clear warm pool in Redis
make runner-pool-clear

# Restart API to reset state
ssh ec2-user@api.withkeystone.com "docker restart keystone-api"
```
