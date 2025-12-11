# AI Chat Agent Registry Fix Summary

## Problem
The AI chat agent's STEPS viewer connection was being cleaned up as "stale" by the WebSocket registry's health check process, causing responses from the runner to not be delivered to the agent.

### Root Cause
1. The WebSocket registry maintains a list of "healthy" processes by tracking their heartbeats
2. Each process must call `registry.start()` to register itself and begin sending heartbeats
3. The AI chat agent runs as a background task in the main FastAPI process but never called `registry.start()`
4. When the registry's health check runs (every 30 seconds), it sees connections from unregistered processes as "stale" and cleans them up
5. This caused the log: "Cleaned up stale connection ws:registry:scout-xxx:steps from dead process 76527"

### Solution Implemented
Modified `RegistryBasedWebSocketProxy` in `/app/features/ai_chat/agent.py` to:

1. **Check if registry is started** when connecting:
   ```python
   if not hasattr(registry, '_health_check_task') or registry._health_check_task is None:
       logger.warning("Registry not started for this process - starting it now to prevent stale connection cleanup")
       await registry.start()
       self._started_registry = True
   ```

2. **Also start the router** if needed:
   ```python
   if not hasattr(router, '_router_task') or router._router_task is None:
       logger.warning("Router not started for this process - starting it now")
       await router.start()
       self._started_router = True
   ```

3. **Track what we started** so we can clean up properly later

4. **Enhanced heartbeat logging** to help debug issues:
   - Logs every 3rd heartbeat (once per minute) with process ID
   - Helps verify the heartbeat loop is running correctly

### How This Fixes the Issue
1. When the AI chat agent starts, it now ensures its process is registered with the registry
2. The registry's health check will see the agent's process in the healthy processes list
3. The agent's connection won't be cleaned up as stale
4. Messages from the runner will be properly delivered to the agent

### Testing the Fix
To verify this fix works:
1. Start an AI chat session in Studio
2. Monitor logs for "Registry not started for this process" warning
3. Check that the connection is not cleaned up after 30+ seconds
4. Verify the agent continues to receive responses from the runner

### Additional Benefits
- The fix is self-contained and only affects AI chat agents
- It doesn't interfere with the normal WebSocket infrastructure
- The registry/router will be properly cleaned up when the agent closes
- Enhanced logging helps debug any future connection issues
