# Analysis: Test Run Failures at 25 Minutes

## Root Cause Identified
Your test runs are failing due to Celery's soft time limit being reached at exactly 25 minutes (1500 seconds).

## Key Findings

### 1. Worker Infrastructure Status
- **Region Mismatch**: Your infrastructure is split between regions:
  - API/Runner services: us-west-2
  - Celery workers: us-west-1
  - This isn't causing the timeout but may add latency

- **Worker Status**:
  - `celery-runs-worker`: 2 instances running ✓
  - `celery-suite-runs-worker`: 0 instances running (but has 1 desired) ⚠️

### 2. Timeout Configuration
From `backend/app/tasks/__init__.py`:
```python
celery_app.conf.task_time_limit = 1800  # 30 minute hard timeout
celery_app.conf.task_soft_time_limit = 1500  # 25 minute soft timeout
```

The soft timeout (1500s = 25 minutes) is being hit, causing the `SoftTimeLimitExceeded` error.

### 3. Queue Processing
- No tasks stuck in queues (all queues empty)
- Workers are processing tasks but timing out
- Very long queue times observed (420+ minutes) suggest workers were down earlier

### 4. Additional Issues Found
- Multiple compile errors: `'targetDescription'`, `'cache'` fields missing
- Invalid runner API key errors for AI assertions
- Suite runs worker not running (0/1 desired)

## Summary
The primary issue is that your tests are taking longer than 25 minutes to complete, triggering Celery's soft time limit. This is a protective mechanism to prevent runaway tasks.

## Potential Solutions (DO NOT IMPLEMENT YET)
1. Increase the soft time limit in Celery configuration
2. Optimize test execution to complete within 25 minutes
3. Fix the suite runs worker that's not starting
4. Address the compile errors in test definitions
5. Fix the runner API key configuration
