# Warm Pool Disconnect Pattern Fix

## Problem Summary

Frontend WebSocket connections are persistently attempting to reconnect to steps endpoints with stale session IDs, causing log spam and unnecessary load. These connections are immediately rejected because no control connection or warm pool mapping exists.

## Root Cause

1. **Stale Frontend Connections**: When users navigate away from Studio or close their browser, the frontend WebSocket connections continue attempting to reconnect
2. **No Cleanup Mechanism**: There's no mechanism to tell the frontend to stop retrying for non-existent sessions
3. **Aggressive Retry Logic**: Frontend retries every ~2 seconds indefinitely

## Affected Session IDs (from logs)
- `164f5eb9-09ad-48e8-b33b-bd330feed6af`
- `c2acc706-9f1d-4d40-adb1-9a4f35214a40`
- `a89c66ce-f2cb-45d6-be0e-2d9fcc741d28`
- `f4c8aa94-db19-4256-a352-d9fc8b7f9ac9`
- `36077004-d8bb-4a7d-920c-f4cf919e24a9`
- `b22aa459-f2c9-4490-a857-937e15680779`
- `7bffee2a-473c-4cef-838b-237ce974f3f9`
- `ac413ad2-bc8f-4a6a-bac1-a1e12f214728`
- `43e819a2-68c2-4024-9095-fbf8879608ad`

## Recommended Fixes

### 1. Frontend WebSocket Connection Management (Immediate Fix)

Update the frontend to:
- Stop reconnection attempts after a certain number of failures
- Clear WebSocket connections when navigating away from Studio
- Implement exponential backoff for reconnection attempts

```typescript
// frontend/src/features/studio/hooks/useWebSocket.ts

const MAX_RECONNECT_ATTEMPTS = 5;
const INITIAL_RECONNECT_DELAY = 1000; // 1 second

// Add reconnection logic with exponential backoff
const reconnectWithBackoff = (attempt: number) => {
  if (attempt >= MAX_RECONNECT_ATTEMPTS) {
    console.log(`Max reconnection attempts reached for session ${sessionId}`);
    return;
  }

  const delay = INITIAL_RECONNECT_DELAY * Math.pow(2, attempt);
  setTimeout(() => {
    connectWebSocket();
  }, delay);
};

// Clean up on unmount or navigation
useEffect(() => {
  return () => {
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
  };
}, []);
```

### 2. Backend Session Validation (Medium-term Fix)

Add session validation to reject connections for expired/non-existent sessions more gracefully:

```python
# backend/app/features/worker/service_handlers.py

async def handle_steps_websocket(websocket: WebSocket, session_id: str) -> None:
    # Early session validation
    redis = await _get_redis()
    session_exists = await redis.exists(f"session:{session_id}")

    if not session_exists:
        # Session doesn't exist - reject with specific code
        if websocket.client_state == WebSocketState.CONNECTING:
            await websocket.accept()
        await websocket.close(code=4404, reason="Session not found")
        logger.info(f"[STEPS WS] Rejected connection for non-existent session {session_id}")
        return
```

### 3. Session TTL and Cleanup (Long-term Fix)

Implement proper session lifecycle management:

```python
# When creating a session
await redis.setex(f"session:{session_id}", 3600, session_data)  # 1 hour TTL

# Add cleanup task
async def cleanup_stale_sessions():
    """Remove stale WebSocket registry entries for expired sessions"""
    while True:
        try:
            # Get all registered connections
            all_connections = await registry.get_all_connections()

            for session_id, conn_types in all_connections.items():
                # Check if session still exists
                session_exists = await redis.exists(f"session:{session_id}")
                if not session_exists:
                    # Clean up registry entries
                    for conn_type in conn_types:
                        await registry.remove_connection(session_id, conn_type)
                    logger.info(f"Cleaned up stale registry entries for session {session_id}")
        except Exception as e:
            logger.error(f"Error in session cleanup: {e}")

        await asyncio.sleep(300)  # Run every 5 minutes
```

### 4. WebSocket Close Codes (Immediate Fix)

Use specific close codes to help frontend distinguish between temporary and permanent failures:

```python
# In handle_steps_websocket
if not control_conn and not proxy_session:
    # Different codes for different scenarios
    if not await redis.exists(f"session:{session_id}"):
        await websocket.close(code=4404, reason="Session not found")
    else:
        await websocket.close(code=4401, reason="No control connection ready")
```

Frontend can then handle these codes differently:
- 4404: Stop reconnecting (session doesn't exist)
- 4401: Retry with backoff (temporary issue)

## Implementation Priority

1. **Immediate**: Update frontend reconnection logic with max attempts and exponential backoff
2. **Short-term**: Add session validation in backend WebSocket handlers
3. **Medium-term**: Implement proper session TTL and cleanup mechanisms
4. **Long-term**: Comprehensive session lifecycle management with proper cleanup

## Testing

1. Open Studio and create a session
2. Close the browser tab without properly disconnecting
3. Monitor logs to ensure:
   - Reconnection attempts stop after max attempts
   - No continuous log spam
   - Proper cleanup of stale sessions

## Monitoring

Add metrics to track:
- Number of rejected WebSocket connections by reason
- Average reconnection attempts per session
- Stale session cleanup rate
