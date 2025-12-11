# Root Cause Analysis: Runner Version Mismatch

## The Problem
Tests are failing because of a **version mismatch** between the backend and runner:

1. **Backend sends**: `ENV_SETUP` command via WebSocket to configure environment variables
2. **Runner expects**: Environment variables to be set via `process.env` before starting
3. **Result**: Runner returns `unknown_command` and the test immediately aborts with `SESSION_END`

## Evidence

### From Runner Logs:
```
[Runner] Received command { cmd: { type: 'ENV_SETUP', env: {...} } }
unknown_command { type: 'ENV_SETUP', ... }
[runner] Sending error response: {"event":"command_status","status":"unknown_command"}
[Runner] Received command { cmd: { type: 'SESSION_END' } }
```

### From Backend Code:
```python
# backend/app/tasks/ecs_launcher.py
env_msg = {"type": "ENV_SETUP", "env": env or {}, "baseUrl": base_url}
await ws.send_json(env_msg)
```

### From Runner Code:
```javascript
// runner/index.js - No handler for ENV_SETUP
if (!handler) {
    console.log('unknown_command', cmd);
    return ws.send(JSON.stringify({status: 'unknown_command'}));
}

// runner/ctx.js - Expects env vars from process.env
BASE_URL: process.env.BASE_URL || '',
```

## Why This Happens

The backend and runner are out of sync:
- Backend was updated to send environment configuration dynamically via WebSocket
- Runner still expects environment variables to be set at container startup
- When runner receives `ENV_SETUP`, it doesn't recognize the command and aborts

## Timeline
1. Worker successfully leases runner from warm pool ✓
2. Worker connects via WebSocket ✓
3. Worker sends `SESSION_ID` - Runner handles it ✓
4. Worker sends `ENV_SETUP` - Runner returns `unknown_command` ✗
5. Worker immediately sends `SESSION_END` to abort ✗
6. After 25 minutes, Celery timeout kills the hung worker

## Why 7-Hour Queue Times?
The 420+ minute queue times indicate workers were completely down earlier. When they came back up, they processed the backlog but hit this version mismatch issue.

## Solutions
1. **Update runner** to handle `ENV_SETUP` command
2. **Update backend** to use the old method (environment variables at startup)
3. **Deploy matching versions** of backend and runner together

The runner containers in the warm pool are running an older version that doesn't support the `ENV_SETUP` command that the backend is now sending.
