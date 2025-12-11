# Unified Architecture Example: Location Picking

This example shows how the unified architecture dramatically simplifies feature implementation.

## Current Implementation (Complex, Dual-Path)

### 1. Studio Frontend
```typescript
// Current: Different code paths
async function setLocation(lat: number, lng: number) {
  const session = getCurrentSession();

  if (session.mode === 'proxy') {
    // Special handling for proxy sessions
    await wsConnection.send({
      type: 'proxy_command',
      command: 'set_location',
      sessionId: session.id,
      data: { lat, lng }
    });
  } else {
    // Direct handling for ECS sessions
    await wsConnection.send({
      type: 'execute_step',
      step: {
        type: 'SET_LOCATION',
        location: { lat, lng }
      }
    });
  }
}
```

### 2. Backend Handler
```python
# Current: Two different code paths

# For ECS sessions
async def handle_steps_websocket(websocket: WebSocket, session_id: str):
    if message['type'] == 'execute_step':
        step = message['step']
        if step['type'] == 'SET_LOCATION':
            # Send to ECS container
            agent_ws = _CONNECTIONS[session_id]['agent_ws']
            await agent_ws.send_json(message)

# For Proxy sessions - need special handling
async def handle_proxy_message(message: dict):
    if message['command'] == 'set_location':
        # Forward through proxy manager
        await proxy_manager.forward_to_cli(
            message['sessionId'],
            {
                'type': 'set_location',
                'location': message['data']
            }
        )
```

### 3. CLI Implementation
```typescript
// Current: Special proxy handling
if (message.type === 'set_location') {
  // Need to handle specially for proxy
  await handleLocationSetting(message.location);
}
```

## Unified Implementation (Simple, Single-Path)

### 1. Protocol Definition
```typescript
// runner-protocol/messages.ts
interface SetLocationMessage {
  type: 'runner.setLocation';
  location: {
    latitude: number;
    longitude: number;
    accuracy?: number;
  };
}

interface LocationSetResponse {
  type: 'runner.locationSet';
  success: boolean;
  error?: string;
}
```

### 2. Studio Frontend (Unified)
```typescript
// ONE implementation for ALL runner types
async function setLocation(lat: number, lng: number) {
  await runnerConnection.send({
    type: 'runner.setLocation',
    location: {
      latitude: lat,
      longitude: lng
    }
  });

  const response = await runnerConnection.waitForResponse();
  if (!response.success) {
    throw new Error(response.error);
  }
}
```

### 3. Backend (Unified)
```python
# ONE handler for ALL runner types
async def handle_studio_message(
    message: dict,
    runner: RunnerAdapter  # Could be ECS or CLI
):
    # Just forward - no special cases!
    await runner.send(message)

    # Forward response back
    response = await runner.receive()
    await studio_ws.send_json(response)
```

### 4. Runner Implementation (Both ECS and CLI)
```typescript
// Same implementation in both ECS container and CLI
async function handleRunnerMessage(message: Message) {
  switch (message.type) {
    case 'runner.setLocation':
      try {
        await page.setGeolocation({
          latitude: message.location.latitude,
          longitude: message.location.longitude,
          accuracy: message.location.accuracy || 0
        });

        return {
          type: 'runner.locationSet',
          success: true
        };
      } catch (error) {
        return {
          type: 'runner.locationSet',
          success: false,
          error: error.message
        };
      }
  }
}
```

## Benefits Illustrated

### Before (Current Architecture)
- **4 different implementations** needed
- **Special proxy forwarding** logic
- **Different message formats** for ECS vs CLI
- **Testing needed** for both paths
- **Documentation** for both modes
- **Bug fixes** needed in multiple places

### After (Unified Architecture)
- **1 implementation** for all modes
- **No special forwarding** - just protocol messages
- **Same message format** everywhere
- **Test once**, works everywhere
- **Single documentation**
- **Fix bugs once**

## Real Impact on Development

### Adding a New Feature (e.g., Network Throttling)

#### Current Architecture (2-3 days work):
1. Design ECS message format (2 hours)
2. Implement in ECS handler (4 hours)
3. Design proxy message format (2 hours)
4. Add proxy forwarding logic (4 hours)
5. Implement in CLI (4 hours)
6. Test ECS path (2 hours)
7. Test proxy path (2 hours)
8. Document both paths (2 hours)
9. Fix inevitable inconsistencies (4+ hours)

**Total: ~26 hours**

#### Unified Architecture (< 1 day):
1. Add to protocol definition (1 hour)
2. Implement in runner (3 hours)
3. Test protocol compliance (2 hours)
4. Document protocol message (1 hour)

**Total: ~7 hours**

## Code Reduction

### Current Architecture
```
backend/app/features/worker/service.py: ~1500 lines
backend/app/features/worker/proxy.py: ~300 lines
cli/src/server.ts: ~500 lines (proxy handling)
frontend (special proxy handling): ~200 lines
---
Total: ~2500 lines of divergent code
```

### Unified Architecture
```
backend/app/features/worker/unified_handler.py: ~200 lines
shared/runner-protocol/: ~300 lines
runner implementation: ~500 lines (shared)
---
Total: ~1000 lines of unified code
```

**60% code reduction** while gaining features!

## Migration Example

Here's how we'd migrate location picking:

```python
# Step 1: Add to protocol
RUNNER_PROTOCOL_V2 = {
    "messages": {
        "runner.setLocation": {
            "request": {"location": {"latitude": "number", "longitude": "number"}},
            "response": {"success": "boolean", "error": "string?"}
        }
    }
}

# Step 2: Update runners to handle new message
# (Both ECS and CLI implement the same handler)

# Step 3: Remove old proxy-specific code
# - Delete proxy forwarding for location
# - Delete special Studio handling
# - Delete dual implementations

# Step 4: Everything just works!
```

## Summary

The unified architecture transforms Keystone from a system where every feature needs multiple implementations to one where features are implemented once and work everywhere. This is achieved by:

1. **Protocol-first design**: Define messages, not implementations
2. **Adapter pattern**: Hide runner differences behind common interface
3. **Single code path**: One handler for all runner types
4. **Automatic feature parity**: New features work everywhere by default

This approach would reduce development time for new features by 70%+ while eliminating entire classes of bugs related to feature parity.
