# Analysis: The Real Issue - Runner Connection Hanging

## Root Cause
Your tests are NOT taking 25 minutes to run. They complete in 5-8 seconds when working properly. The issue is that the WebSocket connections to runners are hanging, causing the Celery workers to wait until the 25-minute soft timeout kills them.

## Evidence

### 1. Successful Test Executions
- Run e4ef960d: Completed in 7.2 seconds
- Run 6d165ec1: Completed in 5.8 seconds
- Run 67d80d14: Completed in 8.1 seconds

### 2. The Hanging Pattern
From the logs:
```
[Worker] Leased warm runner warm-a4711f95
[Worker] Connecting to runner via WebSocket: wss://api.withkeystone.com/api/v1/ws/steps/warm-a4711f95
[Worker] WebSocket connected to runner
[Worker] Sent session ID setup
[Worker] Sent environment setup
[Worker] All 1 commands sent
[Worker] runner launched, processing events
[Worker] starting event loop
```

Then... silence until the 25-minute timeout hits.

### 3. Regional Mismatch
- Celery workers: Running in us-west-1
- API endpoint: Connecting to api.withkeystone.com (likely us-west-2)
- This cross-region communication may be causing connection issues

### 4. Runner Pool Issues
The workers are successfully leasing runners from a "warm pool" but these runners seem to be:
- Not responding properly
- Hanging on WebSocket connections
- Possibly in a bad state

## The Real Problems

1. **Runner connections are hanging** - WebSocket connections establish but then stop responding
2. **Cross-region communication** - Workers in us-west-1 connecting to API in us-west-2
3. **No runner tasks running** - `aws ecs list-tasks` shows no runner tasks in either region
4. **Warm pool might be stale** - Runners in the pool may be in a bad state

## Why 7-Hour Queue Times?
The very long queue times (420+ minutes) suggest the workers were down earlier and tasks accumulated. When workers finally started, they began processing the backlog but hit the runner connection issue.

## Summary
The 25-minute timeout is a symptom, not the cause. Your tests run in seconds when working, but the runner connections are hanging, causing workers to wait until Celery's protective timeout kicks in.
