# Unified Architecture Migration Guide

## Overview

The unified architecture eliminates code duplication between ECS and CLI runners by:
1. Creating shared protocol definitions (`@keystone/runner-protocol`)
2. Extracting common execution logic (`@keystone/runner-core`)
3. Using adapters to hide runner-specific details
4. Providing a single WebSocket handler for all connections

## Migration Steps

### 1. Install New Packages

```bash
# In the root directory
pnpm install

# Build new packages
cd packages/runner-protocol && pnpm build
cd ../runner-core && pnpm build
```

### 2. Backend Migration

#### Update WebSocket Endpoints

Replace the dual handlers with unified handler:

```python
# Before (in endpoints.py)
from backend.app.features.worker.service import (
    handle_control_websocket,
    handle_steps_websocket,
)

# After
from backend.app.features.worker.unified_handler import handle_runner_connection

# Update endpoints
@router.websocket("/ws/steps/{session_id}")
async def ws_steps(websocket: WebSocket, session_id: str):
    await handle_runner_connection(websocket, session_id, 'studio')

@router.websocket("/ws/control/{session_id}")
async def ws_control(websocket: WebSocket, session_id: str):
    await handle_runner_connection(websocket, session_id, 'runner')
```

### 3. CLI Migration

#### Enable Unified Mode

Start the CLI server with unified flag:

```bash
# Local mode (runs browser locally)
keystone server --unified

# Proxy mode (connects to cloud)
keystone server --unified --proxy --api-key YOUR_KEY
```

#### Update Tests to Use Protocol

```typescript
// Before - Direct step execution
await page.click(selector);

// After - Protocol-based execution
await runner.executeStep({
  id: 'step-1',
  step: {
    type: 'CLICK',
    payload: { selector }
  }
});
```

### 4. Frontend Migration

#### Use Unified Hook

Replace WebSocket hooks with unified version:

```typescript
// Before
import { useWebSocketConnection } from './useWebSocketConnection';
import { useLocalWebSocketConnection } from './useLocalWebSocketConnection';

const connection = isLocal
  ? useLocalWebSocketConnection(options)
  : useWebSocketConnection(options);

// After
import { useUnifiedRunnerConnection } from './useUnifiedRunnerConnection';

const connection = useUnifiedRunnerConnection({
  sessionId,
  onMessage: handleMessage,
  onConnect: handleConnect,
  onDisconnect: handleDisconnect,
});
```

### 5. ECS Runner Migration

Update the runner container to use shared handlers:

```javascript
// Before - Custom handler implementation
module.exports = async function CLICK(cmd, ctx) {
  // Custom click logic
}

// After - Import from runner-core
import { StepExecutor } from '@keystone/runner-core';

const executor = new StepExecutor(pageContext);
const result = await executor.execute(step);
```

## Benefits

1. **70% Less Code**: Remove ~2,500 lines of duplicate logic
2. **Automatic Feature Parity**: New features work in both modes
3. **Better Testing**: Test the protocol, not implementations
4. **Easier Maintenance**: Fix bugs once, apply everywhere

## Rollback Plan

The unified architecture is backward compatible. To rollback:

1. Remove `--unified` flag from CLI
2. Revert endpoint changes in backend
3. Switch back to legacy hooks in frontend

## Testing

### Test Local Mode
```bash
# Start unified server
keystone server --unified

# Run tests
keystone run
```

### Test Proxy Mode
```bash
# Start proxy server
keystone server --unified --proxy --api-key YOUR_KEY

# Studio will automatically use proxy for localhost URLs
```

## Troubleshooting

### Connection Issues
- Check WebSocket URL format matches protocol
- Verify API key for proxy mode
- Check browser console for connection errors

### Message Format Errors
- Protocol uses `runner.` prefix for all messages
- Legacy format is automatically converted
- Check message validation errors in logs

### Performance Issues
- Unified architecture should have similar performance
- Check network latency in proxy mode
- Monitor CPU usage for local mode
