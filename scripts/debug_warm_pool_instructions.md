# Warm Pool Debugging Instructions

## What We've Added

### 1. Enhanced Logging in `backend/app/features/worker/service.py`

- **Pool Status Checks**: Now logs sample session IDs when checking pool status
- **In-Use Set Modifications**: Logs before/after counts when adding/removing from in_use set
- **Stack Traces**: Shows which function is modifying the in_use set
- **Worker ID & Timestamps**: All operations now log worker process ID and timestamp
- **Cleanup Operations**: Detailed logging of all cleanup removals with reasons

### 2. Fallback Recovery in `stop_worker_session()`

If the in_use set is empty when stopping a session, the code now:
- Reconstructs warm runner metadata from session metadata
- Still returns the runner to the idle pool
- Logs a warning about the empty in_use set

### 3. Monitoring Scripts

#### `/scripts/monitor_warm_pool_redis.py`
Real-time monitoring of warm pool Redis keys:
```bash
python scripts/monitor_warm_pool_redis.py
```
Shows all changes to `warm_pool:idle` and `warm_pool:in_use` as they happen.

#### `/scripts/debug_warm_pool.py`
Analyzes current state and finds discrepancies:
```bash
python scripts/debug_warm_pool.py
```

#### `/scripts/fix_warm_pool_sync.py`
Can restore missing runners to the pool:
```bash
python scripts/fix_warm_pool_sync.py
```

## How to Debug

### 1. Start Monitoring
In a separate terminal, run:
```bash
python scripts/monitor_warm_pool_redis.py
```

### 2. Watch Backend Logs
Look for these new log patterns:
```
DEBUG_RUNNER: [POOL_IDLE_SAMPLE] - Shows what's in idle pool
DEBUG_RUNNER: [POOL_INUSE_SAMPLE] - Shows what's in in_use set
DEBUG_RUNNER: [CLEANUP_INUSE_CHECK_START] - When cleanup starts
DEBUG_RUNNER: [CLEANUP_REMOVING_FROM_INUSE] - When cleanup removes something
DEBUG_RUNNER: [WARM_POOL_MOVED_TO_INUSE] - When runner added to in_use
DEBUG_RUNNER: [INUSE_ADD_CALLER] - Stack trace of who added to in_use
```

### 3. Key Things to Look For

1. **Between Pool Checks**: If total drops from 8 to 6, look for:
   - `CLEANUP_REMOVING_FROM_INUSE` logs
   - Multiple workers running cleanup simultaneously
   - PoolManager reconciliation logs

2. **Empty In-Use Set**: When you see "in_use=0" but expect runners:
   - Check for `CLEANUP_REMOVED_FROM_INUSE` just before
   - Look for worker_id to see if multiple workers are involved
   - Check timestamps for race conditions

3. **Race Conditions**: Look for:
   - Same timestamp with different worker_ids
   - Operations happening within milliseconds

## What We Suspect

The issue appears to be that the `warm_pool:in_use` set is being cleared by:
1. A cleanup task running from another worker
2. The PoolManager reconciliation (runs every 30s)
3. A race condition between multiple operations

The enhanced logging should reveal exactly what's happening.

## Emergency Recovery

If runners are lost:
```bash
# Check current state
python scripts/debug_warm_pool.py

# If runners are missing, restore them
python scripts/fix_warm_pool_sync.py
```
