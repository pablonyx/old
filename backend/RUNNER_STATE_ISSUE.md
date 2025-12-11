# Implement Single Source of Truth for Runner State Management

## Problem

Our current runner state management system tracks runner state across **5 different independent systems** that frequently disagree with each other, causing:

- **"No control connection ready"** errors for runners that are actually alive
- **Zombie runners** that appear alive but are actually dead
- **Lost runners** that disconnect but remain in pools
- **Race conditions** during lease/return operations
- **Session death** when cleanup incorrectly removes active runners

### Current Flawed Architecture

```
1. Connection Registry (ws:registry:{id}) - 15 min TTL
2. Heartbeat Keys (runner:heartbeat:{id}) - 90 sec TTL
3. Warm Pool Lists (warm_pool:idle/in_use) - No TTL
4. Session Metadata (session:{id}) - Inconsistent TTL
5. WebSocket State (in-memory) - Lost on restart
```

These systems operate independently with different timeouts, creating endless state inconsistencies.

## Solution

Implement a **single source of truth** where WebSocket connection state drives everything:

- **WebSocket open** = Runner exists and is available
- **WebSocket closed** = Runner is gone, remove from everywhere
- **One Redis hash** = Complete runner state in `runner:{session_id}`
- **No timers** = Event-driven, not timeout-based
- **No cleanup tasks** = State changes happen instantly on connect/disconnect

## Implementation Plan

### Phase 1: Add New State Tracking ✅

**File: `app/features/worker/service_handlers.py`**

Add connection and disconnection tracking to the control WebSocket handler:

```python
async def handle_control_websocket(websocket: WebSocket, session_id: str):
    """Handler for runner control connections"""
    websocket_id = str(uuid.uuid4())
    redis = await _get_redis()

    try:
        # ===== NEW: RUNNER CONNECTED =====
        await on_runner_connected(session_id, websocket_id, websocket)

        # Existing connection handling code...
        await websocket.accept()
        # ... rest of existing code ...

    except WebSocketDisconnect:
        pass  # Normal disconnect
    except Exception as e:
        logger.error(f"Control WebSocket error: {e}")
    finally:
        # ===== NEW: RUNNER DISCONNECTED =====
        # This ALWAYS runs, even on crash/network failure
        await on_runner_disconnected(session_id, websocket_id)


async def on_runner_connected(session_id: str, websocket_id: str, websocket):
    """Single atomic operation when runner connects"""
    redis = await _get_redis()

    async with redis.pipeline() as pipe:
        pipe.multi()

        # Set complete runner state
        pipe.hset(f"runner:{session_id}", mapping={
            "websocket_state": "connected",
            "websocket_id": websocket_id,
            "pool_state": "idle",
            "connected_at": time.time(),
            "last_activity": time.time(),
            "process_id": CURRENT_PROCESS_ID,
            "claimed_by": "",
            "original_id": session_id  # For warm runners that change IDs
        })

        # Add to idle pool if warm runner
        if session_id.startswith("warm-"):
            pipe.sadd("pool:idle", session_id)

        # Register in process map for routing
        pipe.hset(f"process:{CURRENT_PROCESS_ID}:connections",
                 session_id, websocket_id)

        await pipe.execute()

    logger.info(f"✅ Runner {session_id} CONNECTED and registered")


async def on_runner_disconnected(session_id: str, websocket_id: str):
    """Single atomic operation when runner disconnects"""
    redis = await _get_redis()

    async with redis.pipeline() as pipe:
        # Verify this is the correct connection (prevent race conditions)
        pipe.watch(f"runner:{session_id}")

        stored_id = await redis.hget(f"runner:{session_id}", "websocket_id")
        if stored_id != websocket_id:
            return  # Different connection, ignore

        pipe.multi()

        # Mark as disconnected
        pipe.hset(f"runner:{session_id}", mapping={
            "websocket_state": "disconnected",
            "disconnected_at": time.time()
        })

        # Remove from ALL pools
        pipe.srem("pool:idle", session_id)
        pipe.srem("pool:in_use", session_id)

        # Check if someone was using it
        claimed_by = await redis.hget(f"runner:{session_id}", "claimed_by")
        if claimed_by:
            # Notify consumer their runner died
            pipe.publish(f"session:{claimed_by}:events",
                        json.dumps({
                            "event": "runner_died",
                            "runner_id": session_id,
                            "timestamp": time.time()
                        }))

        # Clean up process registry
        pipe.hdel(f"process:{CURRENT_PROCESS_ID}:connections", session_id)

        # Delete runner state after brief delay (for debugging)
        pipe.expire(f"runner:{session_id}", 300)  # Keep 5 min for logs

        await pipe.execute()

    logger.info(f"❌ Runner {session_id} DISCONNECTED and cleaned up")
```

### Phase 2: Update Lease/Return Operations ✅

**File: `app/features/worker/service.py`**

Replace the existing `_lease_idle()` function:

```python
async def _lease_idle() -> LeaseIdleResult:
    """Atomically lease an idle runner"""
    redis_client = await _get_redis()

    # Get all idle runners
    idle_runners = await redis_client.smembers("pool:idle")

    for runner_id in idle_runners:
        # Try to claim this runner atomically
        async with redis_client.pipeline() as pipe:
            pipe.watch(f"runner:{runner_id}")

            # Check state
            state = await redis_client.hmget(f"runner:{runner_id}",
                                            "websocket_state", "pool_state")

            # Skip if not connected or not idle
            if state[0] != "connected" or state[1] != "idle":
                logger.info(f"Skipping runner {runner_id}: state={state}")
                continue

            # Try to claim it
            pipe.multi()
            pipe.hset(f"runner:{runner_id}", mapping={
                "pool_state": "in_use",
                "claimed_at": time.time()
            })
            pipe.srem("pool:idle", runner_id)
            pipe.sadd("pool:in_use", runner_id)

            try:
                await pipe.execute()

                # Get full metadata for return
                metadata = await redis_client.hgetall(f"runner:{runner_id}")
                logger.info(f"✅ Leased runner {runner_id}")

                return RunnerMetadata(
                    sessionId=runner_id,
                    container_id=metadata.get("container_id", ""),
                    taskArn=metadata.get("task_arn", ""),
                    devToolsUrl=metadata.get("dev_tools_url", "")
                )

            except redis.WatchError:
                continue  # Someone else got it, try next

    logger.info("No idle runners available")
    return None


async def return_runner_to_pool(session_id: str, warm_runner_id: str = None):
    """Return a runner to the idle pool"""
    redis_client = await _get_redis()

    # Use warm_runner_id if this was a warm runner
    runner_id = warm_runner_id or session_id

    async with redis_client.pipeline() as pipe:
        pipe.watch(f"runner:{runner_id}")

        # Verify it's still connected
        state = await redis_client.hget(f"runner:{runner_id}", "websocket_state")
        if state != "connected":
            logger.info(f"Runner {runner_id} disconnected, not returning to pool")
            return

        pipe.multi()

        # Update state
        pipe.hset(f"runner:{runner_id}", mapping={
            "pool_state": "idle",
            "claimed_by": "",
            "returned_at": time.time()
        })

        # Move between pools
        pipe.srem("pool:in_use", runner_id)
        pipe.sadd("pool:idle", runner_id)

        await pipe.execute()

    logger.info(f"✅ Runner {runner_id} returned to idle pool")
```

### Phase 3: Update Connection Checks ✅

**File: `app/features/worker/service.py`**

Add simple, definitive status checks:

```python
async def is_runner_connected(session_id: str) -> bool:
    """Check if a runner is connected - single source of truth"""
    redis_client = await _get_redis()
    state = await redis_client.hget(f"runner:{session_id}", "websocket_state")
    return state == "connected"


async def is_runner_available(session_id: str) -> bool:
    """Check if a runner is available for use"""
    redis_client = await _get_redis()
    data = await redis_client.hmget(f"runner:{session_id}",
                                    "websocket_state", "pool_state")
    return data[0] == "connected" and data[1] == "idle"


async def get_runner_status(session_id: str) -> dict:
    """Get complete runner status from single source"""
    redis_client = await _get_redis()
    data = await redis_client.hgetall(f"runner:{session_id}")

    if not data:
        return {
            "exists": False,
            "connected": False,
            "available": False
        }

    return {
        "exists": True,
        "connected": data.get("websocket_state") == "connected",
        "available": (data.get("websocket_state") == "connected" and
                     data.get("pool_state") == "idle"),
        "in_use": data.get("pool_state") == "in_use",
        "claimed_by": data.get("claimed_by", ""),
        "age": time.time() - float(data.get("connected_at", 0)),
        "last_activity": time.time() - float(data.get("last_activity", 0))
    }
```

### Phase 4: Update Steps Handler ✅

**File: `app/features/worker/service_handlers.py`**

Update the steps handler to use new state:

```python
async def handle_steps_websocket(websocket: WebSocket, session_id: str):
    """Handler for frontend Studio connections"""

    # Check if runner is connected using new state
    if not await is_runner_connected(session_id):
        logger.error(f"No runner connected for session {session_id}")
        await websocket.close(code=4001, reason="No runner connected")
        return

    # Rest of existing handler code...
```

### Phase 5: Remove Old Systems ✅

**Files to modify/remove:**

1. **DELETE `app/tasks/pool_cleanup.py`** - No longer needed!

2. **Remove from `app/workers/beat.py`:**
```python
# DELETE this scheduled task
"cleanup-zombie-runners": {
    "task": "pool_cleanup",
    "schedule": 60.0,
    "options": {"queue": "maintenance"},
}
```

3. **Simplify `app/features/worker/ws_registry.py`:**
   - Remove TTL-based expiry logic
   - Keep only for message routing, not state management

### Phase 6: Handle Edge Cases ✅

**File: `app/core/startup.py`**

Add cleanup for orphaned connections on startup:

```python
async def cleanup_orphaned_runners():
    """Clean up runners from dead processes on startup"""
    redis = await get_redis()

    # Get all process registries
    process_keys = await redis.keys("process:*:connections")

    for key in process_keys:
        process_id = key.split(":")[1]

        # Check if process is ours
        if process_id != CURRENT_PROCESS_ID:
            # Could ping process or check heartbeat
            # For now, clean up old processes on startup
            connections = await redis.hgetall(key)

            for session_id, conn_id in connections.items():
                # Mark runner as disconnected
                await redis.hset(f"runner:{session_id}",
                               "websocket_state", "disconnected")
                await redis.srem("pool:idle", session_id)
                await redis.srem("pool:in_use", session_id)

            # Delete old process registry
            await redis.delete(key)

    logger.info("Cleaned up orphaned runners from dead processes")

# Add to startup sequence
@app.on_event("startup")
async def startup_event():
    await cleanup_orphaned_runners()
```

## Testing Plan

### Unit Tests
1. Test connection tracking on WebSocket open
2. Test disconnection cleanup in finally block
3. Test atomic lease operations
4. Test return to pool operations
5. Test orphaned runner cleanup

### Integration Tests
1. Connect runner → Verify state in Redis
2. Lease runner → Verify atomic transition
3. Disconnect runner → Verify immediate cleanup
4. Process crash → Verify cleanup on restart
5. Network failure → Verify finally block runs

### Load Tests
1. 100 concurrent runner connections
2. Rapid lease/return cycles
3. Mass disconnection handling
4. Process restart under load

## Rollout Plan

### Stage 1: Shadow Mode (1 day)
- Add new state tracking alongside existing system
- Log all state transitions
- Monitor for discrepancies

### Stage 2: Read from New System (2 days)
- Status checks use new state
- Keep old system as fallback
- Monitor for issues

### Stage 3: Write to New System (2 days)
- Lease/return use new state
- Old cleanup tasks still run
- Can roll back if needed

### Stage 4: Remove Old System (1 day)
- Disable cleanup tasks
- Remove old state checks
- Simplify registry

## Success Metrics

### Must Have (Launch Criteria)
- ✅ No zombie runners (dead runners removed within 1 second)
- ✅ No false disconnections (live runners never marked dead)
- ✅ Atomic state transitions (no partial updates)
- ✅ Survive process restarts (cleanup on startup)

### Should Have (1 Week)
- 📊 99.9% connection tracking accuracy
- 📊 Zero runner leaks per day
- 📊 50% reduction in "no control connection" errors
- 📊 90% reduction in runner-related incidents

## Risks & Mitigations

| Risk | Impact | Mitigation |
|------|--------|------------|
| Finally block doesn't run | Orphaned runners | Add backup heartbeat monitor (runs every 2 min) |
| Redis pipeline failures | State corruption | Use WATCH/MULTI/EXEC for all operations |
| Process crashes | Lost connections | Cleanup on startup + process registry |
| Network partitions | Split brain | Single source of truth in Redis |

## Resources Needed

- **Engineering**: 3-5 days for implementation
- **Testing**: 2 days for comprehensive testing
- **Monitoring**: Add metrics for state transitions
- **Documentation**: Update runner architecture docs

## Dependencies

- Redis 6.2+ (for better pipeline support)
- No external dependencies
- No database schema changes

## Alternatives Considered

1. **Fix existing system** - Too complex, 5 systems will never stay in sync
2. **Use database** - Too slow for WebSocket events
3. **Use in-memory state** - Lost on restart, doesn't work multi-process
4. **Keep heartbeats** - Adds complexity, WebSocket state is sufficient

## Conclusion

This change will transform our runner management from a fragile, timeout-based system with 5 sources of truth to a robust, event-driven system with a single source of truth. The WebSocket connection state becomes the definitive indicator of runner availability, eliminating entire classes of bugs and race conditions.

**Estimated Impact**: 90% reduction in runner-related issues, 100% elimination of zombie runners, significant reduction in code complexity.

## References

- [Current System Analysis](./RUNNER_LIFECYCLE_ANALYSIS.md)
- [WebSocket Integration Assessment](./WEBSOCKET_RUNNER_ASSESSMENT.md)
- [Original Fix PR #xxx] - Connection registry TTL fix

---

**Labels**: `backend`, `infrastructure`, `reliability`, `high-priority`

**Assignee**: TBD

**Milestone**: Q1 2025 Reliability
