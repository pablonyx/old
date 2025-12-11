# Complete WebSocket & Runner Integration Assessment

## 🔍 All Places WebSockets & Runners Interact

### 1. **Primary WebSocket Endpoints**

#### `/ws/control/{session_id}` (Control Channel - Runner → Backend)
- **File**: `app/features/worker/endpoints.py:639`
- **Handler**: `handle_control_websocket()` in `service_handlers.py`
- **Purpose**: Runners connect here to receive commands
- **Current Issues**:
  - Registration in multiple places (registry, pools, heartbeats)
  - No atomic state management
  - Disconnect handling in finally block but not always reliable
- **New System Impact**: ✅ Perfect place to set `websocket_state: connected`

#### `/ws/steps/{session_id}` (Steps Channel - Frontend → Backend)
- **File**: `app/features/worker/endpoints.py:948`
- **Handler**: `handle_steps_websocket()` in `service_handlers.py`
- **Purpose**: Frontend Studio connects here to send commands
- **Current Issues**:
  - Checks for control connection before allowing
  - Can be rejected if registry expired
- **New System Impact**: ✅ Will check `runner:{session_id}` websocket_state

#### `/proxy` (Legacy Proxy WebSocket)
- **File**: `app/features/worker/endpoints.py:1297`
- **Purpose**: Old proxy system
- **New System Impact**: ⚠️ May need migration

### 2. **Runner Lifecycle Management**

#### `start_worker()` Function
- **Files**:
  - `app/features/worker/service.py`
  - `app/tasks/ecs_launcher.py`
  - `app/tasks/ecs_launcher_v2.py`
- **Purpose**: Starts new runners (Docker/ECS)
- **Current Issues**:
  - Complex warm pool vs fresh runner logic
  - Multiple Redis operations not atomic
- **New System Impact**:
  - ✅ Won't need to add to pools manually
  - ✅ Runner adds itself when WebSocket connects

#### `stop_worker()` Function
- **Files**: `app/features/worker/service.py`
- **Purpose**: Stops runners and returns warm ones to pool
- **Current Issues**:
  - Complex logic to determine if warm runner
  - Session ID restoration is error-prone
  - Multiple non-atomic Redis operations
- **New System Impact**:
  - ✅ Just close WebSocket, cleanup happens automatically
  - ✅ No manual pool management needed

#### `_lease_idle()` Function
- **File**: `app/features/worker/service.py:1690`
- **Purpose**: Takes runner from idle pool
- **Current Issues**:
  - Uses Redis transactions but complex
  - Checks heartbeat as secondary validation
  - Can lease dead runners
- **New System Impact**:
  - ✅ Will check websocket_state first
  - ✅ Atomic claim operation

### 3. **AI Agent Systems**

#### AI Chat Agent
- **File**: `app/features/ai_chat/agent.py`
- **Purpose**: Uses runners for browser automation
- **How it works**:
  - Connects as STEPS client
  - Sends commands through router
- **New System Impact**: ✅ No changes needed, uses standard interfaces

#### Test Generator Agent
- **File**: `app/agents/test_generator.py`
- **Purpose**: Generates tests using runners
- **New System Impact**: ✅ Benefits from more reliable runner state

#### Scout/Swarm Tasks
- **Files**:
  - `app/features/user_qa_scout/tasks.py`
  - `app/features/user_qa_swarm/executor.py`
- **Purpose**: QA automation using runners
- **New System Impact**: ✅ More reliable runner availability

### 4. **Router & Registry Systems**

#### WebSocketRouter
- **File**: `app/features/worker/ws_router.py`
- **Purpose**: Routes messages between connections
- **Current Issues**:
  - Complex session mapping logic
  - Relies on registry for routing
- **New System Impact**:
  - ⚠️ Need to ensure router uses new state
  - ✅ Can simplify routing logic

#### WebSocketRegistry
- **File**: `app/features/worker/ws_registry.py`
- **Purpose**: Tracks all WebSocket connections
- **Current Issues**:
  - Separate from pool management
  - TTL-based expiry
- **New System Impact**:
  - ⚠️ Could be simplified or removed
  - ⚠️ Or adapted to use new runner state

### 5. **Background Tasks & Cleanup**

#### pool_cleanup Task
- **File**: `app/tasks/pool_cleanup.py`
- **Purpose**: Removes zombie runners
- **Schedule**: Every 60 seconds
- **New System Impact**:
  - ✅ Can be REMOVED entirely
  - ✅ Cleanup happens on disconnect

#### Pool Manager
- **File**: `app/features/worker/pool_manager.py`
- **Purpose**: Manages warm pool scaling
- **Current Issues**:
  - Complex reconciliation logic
  - Fights with other systems
- **New System Impact**:
  - ⚠️ Needs major refactoring
  - ✅ Or could be simplified significantly

#### ECS Sync Tasks
- **Files**: Various ECS-related tasks
- **Purpose**: Sync Redis with ECS state
- **New System Impact**:
  - ⚠️ Still needed for ECS task management
  - ✅ But simplified pool tracking

### 6. **Container Management**

#### container_manager.py
- **Purpose**: Docker/ECS container lifecycle
- **Functions**:
  - `start_runner()` - Launches containers
  - `stop_runner()` - Stops containers
- **New System Impact**:
  - ✅ No changes to container management
  - ✅ Just simpler state tracking

### 7. **Session Mapping & Warm Pool Reuse**

#### Session Mapping
- **Files**: Various, mainly in service.py
- **Purpose**: Maps warm runner IDs to consumer sessions
- **Current Issues**:
  - Complex bidirectional mappings
  - Can get out of sync
- **New System Impact**:
  - ✅ Stored in runner state: `claimed_by`
  - ✅ No separate mapping needed

## 🚨 Critical Integration Points

### Must Handle Correctly:

1. **WebSocket Disconnect in Finally Block**
   ```python
   # service_handlers.py - MUST ALWAYS RUN
   finally:
       await on_runner_disconnected(session_id)
   ```

2. **Process Crashes**
   ```python
   # Need startup cleanup
   async def cleanup_dead_process_connections():
       # Find orphaned connections from dead processes
   ```

3. **Warm Runner ID Changes**
   - When leased: warm-xxx → actual-session-id
   - When returned: actual-session-id → warm-xxx
   - **Solution**: Store original ID in runner state

4. **Multi-Process Coordination**
   - Multiple backend processes
   - WebSocket on one process, requests on another
   - **Solution**: All state in Redis, not memory

5. **ECS Task Lifecycle**
   - Tasks can die without WebSocket closing cleanly
   - **Solution**: ECS event → force disconnect

## ✅ Systems That Will Work As-Is

1. **Frontend Studio** - Just sends to `/ws/steps`
2. **AI Agents** - Use standard interfaces
3. **Container Management** - Unchanged
4. **Test Execution** - Uses start/stop worker

## ⚠️ Systems Needing Changes

### High Priority:
1. **service_handlers.py** - Add connection/disconnection handling
2. **service.py** - Refactor lease/return logic
3. **pool_cleanup.py** - Remove entirely
4. **ws_registry.py** - Simplify or adapt

### Medium Priority:
1. **pool_manager.py** - Simplify reconciliation
2. **ws_router.py** - Use new state for routing
3. **Session mappings** - Store in runner state

### Low Priority:
1. **Monitoring/metrics** - Update to use new state
2. **Debug endpoints** - Update to show new state

## 📋 Implementation Order

### Phase 1: Add New State Tracking
```python
# 1. Add to service_handlers.py control handler
async def handle_control_websocket():
    try:
        # Add connection tracking
        await redis.hset(f"runner:{session_id}", {
            "websocket_state": "connected",
            "websocket_id": str(uuid.uuid4())
        })
    finally:
        # Add disconnection tracking
        await redis.hset(f"runner:{session_id}",
                        "websocket_state", "disconnected")
```

### Phase 2: Update Lease/Return
```python
# 2. Modify _lease_idle() to check new state
if await redis.hget(f"runner:{id}", "websocket_state") != "connected":
    continue  # Skip dead runner
```

### Phase 3: Update Status Checks
```python
# 3. Replace all status checks
# OLD: Check registry, heartbeat, pool
# NEW: Just check runner:{id} websocket_state
```

### Phase 4: Remove Old Systems
- Disable pool_cleanup task
- Remove heartbeat-only checks
- Simplify ws_registry

### Phase 5: Monitor & Verify
- Add logging for all state transitions
- Monitor for orphaned runners
- Verify clean disconnections

## 🎯 Success Criteria

1. **No zombie runners** - Dead runners removed immediately
2. **No false negatives** - Live runners never marked dead
3. **Atomic operations** - No partial state updates
4. **Single source of truth** - runner:{id} has everything
5. **Event-driven** - State changes on events, not timers

## 🔧 Fallback Plan

If issues arise, we can:
1. Keep old system running in parallel
2. Add feature flag to switch between systems
3. Gradually migrate one component at a time
4. Roll back by switching feature flag

This assessment shows the new system will work well because:
- Core WebSocket handlers are centralized
- Most systems just consume runner state
- Changes are localized to a few key files
- Can be implemented incrementally
