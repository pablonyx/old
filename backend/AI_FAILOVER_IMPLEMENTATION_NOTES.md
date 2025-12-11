# AI Failover Implementation Notes

## Summary of Changes

This document outlines the AI failover feature implementation for automatically regenerating failed tests.

## Implementation Details

### 1. Configuration (Phase 5) ✅
Added to `backend/app/core/config.py`:
- `ENABLE_AI_FAILOVER`: bool (default: False)
- `AI_FAILOVER_MAX_ATTEMPTS`: int (default: 3)
- `AI_FAILOVER_COOLDOWN_MINUTES`: int (default: 5)

### 2. Database Models (Phase 3) ✅
**DraftTest model** (`backend/app/features/ai/models.py`):
- `is_failover`: bool
- `parent_test_id`: FK to test_cases.id
- `parent_run_id`: FK to runs.id

**Run model** (`backend/app/features/runs/models.py`):
- `is_regeneration`: bool
- `parent_run_id`: FK to runs.id

**Migration** (`backend/app/db/migrations/versions/add_ai_failover_fields.py`):
- Created migration for new fields

### 3. Failover Task (Phase 2) ✅
Created `regenerate_failed_test` in `backend/app/features/ai/tasks.py`:
- Loads failed run details
- Creates enhanced goal with failure context
- Generates new test using existing TestGeneratorAgent
- Auto-promotes successful tests
- Queues regenerated test for execution

### 4. Failover Trigger (Phase 1) ✅
Modified `backend/app/tasks/run_executor.py`:
- Added trigger after test failure
- Checks for enabled failover, business logic description, and prevents loops

### 5. Frontend Updates (Phase 4) ✅
- Updated `RunRead` schema to include new fields
- Added visual indicators in `RunDebugView` component
- Shows "AI Regenerated" badge and link to parent run

## Edge Cases to Handle

### 1. Runner Pool Exhaustion
**Current**: Basic retry with timeout in `run_test_generation`
**TODO**: Add exponential backoff and queue position tracking

### 2. Cooldown Period
**Current**: Not implemented
**TODO**: Add Redis-based cooldown tracking to prevent rapid retries:
```python
cooldown_key = f"ai_failover:cooldown:{test_case.id}"
if redis_client.exists(cooldown_key):
    logger.info("Test in cooldown period, skipping failover")
    return
redis_client.setex(cooldown_key, settings.AI_FAILOVER_COOLDOWN_MINUTES * 60, "1")
```

### 3. Cost Control
**TODO**: Add daily/monthly limits:
```python
# Add to settings
AI_FAILOVER_DAILY_LIMIT: int = 100
AI_FAILOVER_MONTHLY_LIMIT: int = 1000

# Track in Redis
daily_key = f"ai_failover:daily:{datetime.now().strftime('%Y-%m-%d')}"
monthly_key = f"ai_failover:monthly:{datetime.now().strftime('%Y-%m')}"
```

### 4. Suite Context
**Current**: Scenario variables are passed to regenerated run
**TODO**: Ensure suite-level variables and context are properly maintained

### 5. Concurrent Regeneration Prevention
**TODO**: Add Redis lock to prevent duplicate attempts:
```python
lock_key = f"ai_failover:lock:{failed_run_id}"
if not redis_client.set(lock_key, "1", nx=True, ex=300):  # 5 min lock
    logger.info("Failover already in progress for run")
    return
```

### 6. Notification Integration
**TODO**: Add notifications for failover events:
- Success: "Test automatically fixed via AI"
- Failure: "AI failover attempted but failed"
- Max attempts: "AI failover disabled after 3 attempts"

### 7. Metrics and Monitoring
**TODO**: Add Prometheus metrics:
- `ai_failover_triggered_total`
- `ai_failover_success_total`
- `ai_failover_failure_total`
- `ai_failover_duration_seconds`

### 8. Frontend Type Generation
**IMPORTANT**: The frontend types need to be regenerated:
```bash
cd frontend
npm run openapi:generate
```

### 9. Authentication Context Handling
**Current**: Auth module ID is passed to regenerated test
**TODO**: Verify auth context is properly maintained across regeneration

### 10. Error Message Enhancement
**TODO**: Extract more context from failed steps:
- Element not found → Include nearby elements
- Timeout → Include page state
- Assertion failed → Include actual vs expected

## Testing Checklist

1. [ ] Enable AI failover in environment variables
2. [ ] Run a test that fails
3. [ ] Verify failover is triggered
4. [ ] Check regenerated test is created
5. [ ] Verify UI shows regeneration badge
6. [ ] Test max attempts limit
7. [ ] Test with suite scenarios
8. [ ] Test with auth modules
9. [ ] Monitor performance impact
10. [ ] Check error handling paths

## Deployment Steps

1. Run database migrations:
   ```bash
   cd backend
   alembic upgrade head
   ```

2. Set environment variables:
   ```bash
   ENABLE_AI_FAILOVER=true
   AI_FAILOVER_MAX_ATTEMPTS=3
   AI_FAILOVER_COOLDOWN_MINUTES=5
   ```

3. Regenerate frontend types:
   ```bash
   cd frontend
   npm run openapi:generate
   ```

4. Deploy backend and frontend

5. Monitor logs for failover events

## Future Enhancements

1. **Smart Failure Analysis**: Use AI to categorize failure types
2. **Selective Regeneration**: Only regenerate for certain error types
3. **Learning System**: Track which regenerations succeed
4. **Custom Strategies**: Different regeneration approaches per error type
5. **User Control**: UI to manually trigger regeneration
6. **Batch Processing**: Regenerate multiple related failures together