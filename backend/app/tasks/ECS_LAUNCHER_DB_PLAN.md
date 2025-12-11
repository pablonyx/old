# ECS Launcher Database Operations Plan

## Current State
- **run_executor_v2.py**: Handles all database operations (step results, run status, artifact URLs)
- **ecs_launcher_fresh_v2.py**: Only forwards events, no database access

## Modified State (Current Implementation)
- **ecs_launcher_fresh_v2.py**: Now has optional database operations when `steps` parameter is provided
- **run_executor_v2.py**: Passes `steps` only for non-LOCAL_DEV environments

## Problem: Duplicate Database Operations
With the current changes, both components might try to:
1. Store step results
2. Update run status
3. Set artifact URLs

## Solution Options

### Option 1: Conditional DB Operations (Recommended)
Modify `run_executor_v2.py` to skip database operations when using ECS launcher:

```python
# In run_executor_v2.py
if settings.LOCAL_DEV:
    # Local dev: executor handles DB
    # ... existing DB operations ...
else:
    # ECS: launcher handles DB
    # Skip DB operations, launcher will handle them
    pass
```

### Option 2: Separate Launcher Modes
Create two modes for the launcher:
- **Forwarding Mode**: Just forwards events (current behavior)
- **Persistent Mode**: Handles database operations

```python
# In launcher call
async with runner_launch(
    run_id,
    commands,
    env=final_env,
    persist_results=not settings.LOCAL_DEV,  # Enable DB ops
    steps=steps if not settings.LOCAL_DEV else None,
) as event_stream:
```

### Option 3: Event-Based Coordination
Have launcher emit a special event indicating it handled persistence:

```python
# In launcher after saving to DB
yield {
    "event": "persistence_handled",
    "run_id": run_id,
    "steps_saved": step_counters["total"]
}
```

## Implementation Steps

1. **Phase 1** (Current): Add DB capabilities to launcher ✓
2. **Phase 2**: Modify executor to conditionally skip DB ops
3. **Phase 3**: Add proper error handling and rollback
4. **Phase 4**: Add metrics and monitoring

## Benefits
- **Reduced Latency**: DB operations happen closer to event source
- **Better Isolation**: Each component has clear responsibilities
- **Scalability**: Workers can handle DB ops independently

## Risks
- **Duplicate Data**: If not properly coordinated
- **Transaction Issues**: Distributed transactions are complex
- **Migration Complexity**: Need to handle both old and new behavior
