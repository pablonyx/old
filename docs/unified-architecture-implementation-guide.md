# Unified Architecture Implementation Guide

## Key Changes Required

### 1. Create Runner Protocol Package

```typescript
// packages/runner-protocol/src/index.ts
export interface RunnerMessage {
  id: string;  // For request/response matching
  type: string;
  timestamp: number;
  [key: string]: any;
}

export interface RunnerCapabilities {
  version: string;
  features: {
    location: boolean;
    fileUpload: boolean;
    multiTab: boolean;
    networkThrottle: boolean;
    authentication: boolean;
    [key: string]: boolean;
  };
}

// All message types
export * from './messages/navigation';
export * from './messages/interaction';
export * from './messages/browser';
export * from './messages/session';
```

### 2. Replace Dual WebSocket Handlers

**REMOVE** these separate handlers:
```python
# backend/app/features/worker/service.py
async def handle_control_websocket(...)  # Remove
async def handle_steps_websocket(...)    # Remove
async def handle_proxy_websocket(...)    # Remove
```

**REPLACE** with single unified handler:
```python
# backend/app/features/worker/unified_handler.py
async def handle_runner_connection(
    websocket: WebSocket,
    runner_type: str,  # 'ecs' or 'cli'
    session_id: str
):
    """Single handler for all runner connections"""

    # Create appropriate adapter
    if runner_type == 'ecs':
        adapter = ECSRunnerAdapter(websocket, session_id)
    else:
        adapter = CLIRunnerAdapter(websocket, session_id)

    # Register runner
    await session_manager.register_runner(session_id, adapter)

    # Simple message forwarding loop
    try:
        while True:
            message = await websocket.receive_json()
            await handle_runner_message(message, adapter)
    finally:
        await session_manager.unregister_runner(session_id)
```

### 3. Update Studio Frontend

**CURRENT** (Complex branching):
```typescript
// frontend/src/features/studio/hooks/useWebSocketConnection.ts
const sendCommand = (command: any) => {
  if (isProxySession) {
    // Special proxy handling
    ws.send(JSON.stringify({
      type: 'proxy_forward',
      target: 'cli',
      command
    }));
  } else {
    // Direct ECS handling
    ws.send(JSON.stringify({
      type: 'execute_step',
      step: command
    }));
  }
};
```

**UNIFIED** (Simple protocol):
```typescript
// frontend/src/features/studio/hooks/useRunnerConnection.ts
import { RunnerClient } from '@keystone/runner-protocol/client';

const runner = new RunnerClient(websocket);

// Same API for ALL runner types!
await runner.navigate('https://example.com');
await runner.click('#button');
await runner.setLocation(37.7749, -122.4194);
```

### 4. Update CLI to Implement Full Protocol

**CURRENT** (Ad-hoc message handling):
```typescript
// packages/keystone-cli/src/server.ts
ws.on('message', async (data) => {
  const message = JSON.parse(data);

  // Lots of if/else for different message types
  if (message.type === 'start_session') { ... }
  else if (message.type === 'goto') { ... }
  else if (message.type === 'start_screencast') { ... }
  // etc...
});
```

**UNIFIED** (Protocol-driven):
```typescript
// packages/keystone-cli/src/runner-handler.ts
import { RunnerProtocol, MessageHandler } from '@keystone/runner-protocol';

class LocalRunnerHandler implements MessageHandler {
  async handleMessage(message: RunnerMessage): Promise<RunnerMessage> {
    // Protocol-driven handling
    const handler = this.handlers.get(message.type);
    if (!handler) {
      return { type: 'error', error: `Unknown message type: ${message.type}` };
    }

    return await handler(message);
  }

  // All handlers implement the same interface
  private handlers = new Map([
    ['runner.navigate', this.handleNavigate],
    ['runner.click', this.handleClick],
    ['runner.setLocation', this.handleSetLocation],
    // etc...
  ]);
}
```

### 5. Remove Proxy-Specific Code

**DELETE** these files/functions:
- `backend/app/features/worker/proxy.py` (most of it)
- Proxy forwarding logic in `service.py`
- Special proxy handling in frontend
- CLI proxy mode complexity

**KEEP** only:
- Basic WebSocket connection from CLI to backend
- Session routing logic (simplified)

## Migration Steps

### Step 1: Protocol Package (1 day)
```bash
# Create new package
mkdir packages/runner-protocol
cd packages/runner-protocol
npm init

# Define all message types
# Create client/server libraries
# Generate TypeScript/Python types
```

### Step 2: Adapter Implementation (2 days)
```python
# backend/app/features/worker/adapters/__init__.py
from .base import RunnerAdapter
from .ecs import ECSRunnerAdapter
from .cli import CLIRunnerAdapter
from .mock import MockRunnerAdapter  # For testing!
```

### Step 3: Unified Handler (1 day)
- Implement single WebSocket handler
- Update routing to use adapters
- Remove old handlers

### Step 4: Update CLI (2 days)
- Implement full protocol support
- Remove proxy-specific code
- Add missing features

### Step 5: Update Frontend (1 day)
- Use protocol client library
- Remove branching logic
- Simplify state management

### Step 6: Testing (2 days)
- Protocol compliance tests
- Adapter unit tests
- End-to-end tests with both runners

## Example: Complete Feature Implementation

Here's how to implement screenshot capture in the unified architecture:

```typescript
// 1. Add to protocol
// packages/runner-protocol/src/messages/browser.ts
export interface CaptureScreenshotMessage {
  type: 'runner.captureScreenshot';
  fullPage?: boolean;
  selector?: string;
}

export interface ScreenshotCapturedMessage {
  type: 'runner.screenshotCaptured';
  data: string;  // base64
  mimeType: string;
}

// 2. Implement in runner (same for ECS and CLI)
// packages/runner-core/src/handlers/screenshot.ts
export async function handleCaptureScreenshot(
  message: CaptureScreenshotMessage,
  context: RunnerContext
): Promise<ScreenshotCapturedMessage> {
  const screenshot = await context.page.screenshot({
    fullPage: message.fullPage,
    ...(message.selector && {
      clip: await getElementBounds(message.selector)
    })
  });

  return {
    type: 'runner.screenshotCaptured',
    data: screenshot.toString('base64'),
    mimeType: 'image/png'
  };
}

// 3. Use in Studio (works everywhere!)
const screenshot = await runner.captureScreenshot({
  fullPage: true
});
```

## Benefits Summary

1. **70% less code** to maintain
2. **1 implementation** instead of 2-3
3. **Automatic feature parity**
4. **Easier testing** (test protocol, not implementation)
5. **Faster feature development**
6. **Better documentation** (document protocol once)
7. **Community-friendly** (anyone can implement a runner)

## Next Steps

1. **Get buy-in** on unified architecture
2. **Design protocol v1** with current features
3. **Build protocol package** with types/validation
4. **Implement adapters** for existing runners
5. **Migrate incrementally** feature by feature
6. **Remove old code** once migration complete

This unified architecture would fundamentally improve Keystone's maintainability and development velocity.
