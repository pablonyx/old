# Runner Lifecycle and Pool Management Analysis

## Executive Summary

The current warm pool runner management system tracks runner state across **FIVE different systems** with different TTLs and update mechanisms, creating multiple points of failure and race conditions. The system is fragile because state can become inconsistent between these tracking mechanisms, leading to runners being incorrectly marked as dead or unavailable.

## Current State Tracking Mechanisms

### 1. **Connection Registry** (`ws:registry:{session_id}:ConnectionType.CONTROL`)
- **TTL**: 900 seconds (15 minutes) - recently increased from 5 minutes
- **Updated by**: `heartbeat_connection()` when heartbeats are received
- **Used for**: Checking if a control connection exists when frontend connects
- **Problem**: Was not being refreshed by heartbeats until our recent fix

### 2. **Heartbeat Keys** (`runner:heartbeat:{session_id}`)
- **TTL**: 90 seconds
- **Updated by**: Every heartbeat response from runner (every ~30 seconds)
- **Used for**: Health checks and zombie detection
- **Problem**: Different key than connection registry, can be out of sync

### 3. **Warm Pool Lists/Sets** (Redis data structures)
- **`warm_pool:idle`**: LIST of idle runners (FIFO queue)
- **`warm_pool:in_use`**: SET of in-use runners
- **No TTL**: Persistent until explicitly modified
- **Updated by**: Manual operations (lease, return, cleanup)
- **Problem**: Can contain stale entries if cleanup fails

### 4. **Session Metadata** (`session:{session_id}`)
- **TTL**: Variable (sometimes set, sometimes not)
- **Contains**: Runner metadata, auth info, warm_runner_id mapping
- **Updated by**: Various operations
- **Problem**: Inconsistent TTL management

### 5. **WebSocket Connection State** (in-memory + Redis pubsub)
- **In-memory**: Local process tracking
- **Redis pubsub**: For cross-process communication
- **No persistence**: Lost on process restart
- **Problem**: Can disagree with Redis state

## Runner Lifecycle Flow

### 1. New Runner Connection
```
Runner starts → Connects to /ws/control/{warm-id}
→ Registers in connection registry (900s TTL)
→ Added to warm_pool:idle LIST
→ Heartbeat key created (90s TTL)
→ Session metadata stored
```

### 2. Runner Lease (Idle → In-Use)
```
Consumer requests runner → _lease_idle() called
→ LPOP from warm_pool:idle
→ SADD to warm_pool:in_use
→ Session mapping created (warm-id → consumer-id)
→ Runner switches session ID
→ Heartbeats continue under warm-id
```

### 3. Runner Return (In-Use → Idle)
```
Test completes → stop_worker() called
→ SREM from warm_pool:in_use
→ LPUSH to warm_pool:idle (back to front for immediate reuse)
→ Session ID restored to warm-id
→ Mappings cleaned up
→ Consumer session metadata deleted
```

### 4. Disconnection Detection
```
Multiple mechanisms run independently:
- pool_cleanup task (every 60 seconds) - checks heartbeats
- Connection registry TTL expiry (after 15 minutes)
- WebSocket disconnect events (immediate but unreliable)
- ECS task termination (external)
```

## Critical Issues and Error-Prone Areas

### 1. **Multiple Sources of Truth**
- Heartbeat says alive, registry says dead → Frontend rejected
- Registry says alive, heartbeat expired → Zombie runner
- Pool contains entry, no heartbeat → Stale pool entry

### 2. **Race Conditions**
- Runner connecting while being cleaned up
- Lease operation during heartbeat update
- Multiple consumers trying to lease same runner
- Return to pool while cleanup is running

### 3. **TTL Mismatches**
- Connection registry: 15 minutes
- Heartbeats: 90 seconds
- Pool cleanup threshold: 5 minutes for in-use
- No coordination between these timers

### 4. **Inconsistent State Updates**
- Heartbeats update their own key but didn't update registry (now fixed)
- Pool operations don't always check heartbeat validity
- Session mappings can outlive their runners
- Cleanup operations are not atomic

### 5. **Session ID Confusion**
- Warm runners change session IDs when leased
- Heartbeats continue under original warm-id
- Registry might be under either ID
- Lookups must check both IDs

### 6. **Cleanup Fragility**
- pool_cleanup runs every 60 seconds
- Can delete runners that are actually alive
- No grace period for network delays
- Doesn't coordinate with other cleanup mechanisms

## Why The System Is Flaky

1. **State Synchronization Issues**: Five different systems tracking state independently without a single source of truth

2. **Non-Atomic Operations**: State changes spread across multiple Redis operations that can partially fail

3. **Time-Based Cleanup**: Using TTLs and periodic cleanup instead of event-driven state management

4. **No Health Check Standardization**: Different components check different indicators of "health"

5. **Error Recovery**: No consistent strategy for recovering from partial failures

## Recommendations for a Robust System

### Short-term Fixes (Low Risk)
1. **Standardize on Single Health Indicator**: Use heartbeat as the ONLY source of health truth
2. **Make Registry Refresh Automatic**: Already done - heartbeats now refresh registry
3. **Increase Grace Periods**: Give runners more time before marking them dead
4. **Add Logging**: Track every state transition for debugging

### Medium-term Improvements
1. **Consolidate State**: Merge heartbeat and registry into single Redis hash with all runner info
2. **Atomic Operations**: Use Redis transactions/Lua scripts for all state changes
3. **Event-Driven Updates**: Replace polling with event-based state changes
4. **Add State Machine**: Explicitly model runner states and valid transitions

### Long-term Solution
1. **Single Source of Truth**: One Redis data structure per runner with ALL state
2. **Connection-Based Lifecycle**: Use WebSocket connection events as primary state driver
3. **Remove Time-Based Cleanup**: Only clean up on explicit disconnect events
4. **Implement Proper Leasing**: Use Redis WATCH/MULTI/EXEC for atomic lease operations
5. **Add Runner Self-Reporting**: Runners report their own state periodically

## Proposed New Architecture

### Single Runner State Object
```python
runner:{session_id} = {
    "state": "idle|in_use|disconnected",
    "heartbeat": timestamp,
    "connection_registered": timestamp,
    "consumer_session": "session_id or null",
    "task_arn": "...",
    "metadata": {...},
    "last_state_change": timestamp
}
```

### State Transitions (Atomic)
```python
# All state changes in single transaction
async def transition_runner_state(runner_id, from_state, to_state, updates):
    with redis.pipeline() as pipe:
        pipe.watch(f"runner:{runner_id}")
        current = pipe.hgetall(f"runner:{runner_id}")
        if current["state"] != from_state:
            raise StateConflict()
        pipe.multi()
        pipe.hset(f"runner:{runner_id}", mapping={
            "state": to_state,
            "last_state_change": time.time(),
            **updates
        })
        pipe.execute()
```

### Health Check (Single Method)
```python
async def is_runner_healthy(runner_id):
    data = await redis.hgetall(f"runner:{runner_id}")
    if not data:
        return False

    heartbeat_age = time.time() - float(data.get("heartbeat", 0))
    if heartbeat_age > MAX_HEARTBEAT_AGE:
        return False

    # Could add more checks here
    return True
```

## Conclusion

The current system's complexity and lack of coordination between its components makes it inherently fragile. The multiple tracking mechanisms operate independently with different timeouts and update patterns, creating numerous edge cases where state becomes inconsistent.

The path forward is to:
1. Immediately: Continue fixing synchronization issues (like the registry TTL refresh)
2. Short-term: Standardize on fewer state tracking mechanisms
3. Long-term: Redesign with a single source of truth and atomic state transitions

This will transform the system from "multiple independent trackers that hopefully agree" to "single authoritative state with consistent updates."
