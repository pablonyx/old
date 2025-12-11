# WebSocket Horizontal Scaling Migration Guide

## Overview

This guide describes how to migrate from the current in-memory WebSocket storage to a horizontally scalable Redis-based solution that allows WebSocket connections to be distributed across multiple backend processes.

## New Architecture

### Components

1. **WebSocket Registry** (`ws_registry.py`)
   - Tracks all WebSocket connections across processes
   - Stores connection metadata in Redis
   - Provides health monitoring and automatic cleanup
   - Manages connection lifecycle

2. **WebSocket Router** (`ws_router.py`)
   - Routes messages between connections on different processes
   - Uses Redis Pub/Sub for cross-process communication
   - Implements circuit breaker pattern for fault tolerance
   - Provides message queuing and delivery guarantees

3. **Updated Handlers** (`service_handlers.py`)
   - Use registry for connection tracking
   - Use router for message delivery
   - Support connection recovery
   - Handle process-specific operations

## Migration Steps

### Phase 1: Deploy New Code (No Breaking Changes)

1. **Add new files without removing old ones:**
   ```bash
   backend/app/features/worker/ws_registry.py
   backend/app/features/worker/ws_router.py
   backend/app/features/worker/service_v2.py
   backend/app/features/worker/service_handlers.py
   backend/app/features/worker/startup.py
   backend/app/features/worker/endpoints_v2.py
   ```

2. **Update imports in `main.py`:**
   ```python
   from backend.app.features.worker.startup import worker_lifespan

   # In lifespan context manager
   @asynccontextmanager
   async def lifespan(app: FastAPI):
       # Existing code...

       # Add worker components
       async with worker_lifespan(app):
           yield
   ```

3. **Test with single instance** to ensure everything works

### Phase 2: Enable Registry (Still Backwards Compatible)

1. **Update endpoints to use new handlers:**
   ```python
   # In backend/app/features/worker/endpoints.py
   from backend.app.features.worker.startup import (
       handle_control_websocket,
       handle_steps_websocket,
   )
   ```

2. **Monitor registry metrics:**
   ```bash
   curl http://localhost:8000/api/v1/worker/registry/status
   ```

3. **Verify connections are being registered**

### Phase 3: Enable Cross-Process Routing

1. **Deploy multiple backend instances** (using Docker or multiple processes)

2. **Configure load balancer** without sticky sessions for non-WebSocket endpoints

3. **Use sticky sessions for WebSocket endpoints** temporarily:
   - `/api/v1/ws/control/*`
   - `/api/v1/ws/steps/*`

4. **Monitor cross-process messaging:**
   - Check router metrics
   - Verify message delivery across processes

### Phase 4: Remove Sticky Sessions

1. **Test WebSocket connections** across different backend instances

2. **Remove sticky session configuration** from load balancer

3. **Monitor for any connection issues**

## Configuration

### Environment Variables

```bash
# No new environment variables required
# Uses existing Redis configuration
```

### Redis Requirements

- Redis 5.0+ (for streams support)
- At least 1GB memory for connection tracking
- Enable persistence for connection recovery

### Load Balancer Configuration

#### Nginx Example (Phase 3 - With Sticky Sessions)
```nginx
upstream backend {
    ip_hash;  # Temporary sticky sessions
    server backend1:8000;
    server backend2:8000;
    server backend3:8000;
}

location /api/v1/ws/ {
    proxy_pass http://backend;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
}
```

#### Nginx Example (Phase 4 - Without Sticky Sessions)
```nginx
upstream backend {
    # Remove ip_hash for true round-robin
    server backend1:8000;
    server backend2:8000;
    server backend3:8000;
}

# Same WebSocket configuration as above
```

## Monitoring

### Key Metrics to Watch

1. **Connection Distribution**
   ```python
   GET /api/v1/worker/registry/status

   # Look for:
   - connections per process
   - total connections
   - healthy processes
   ```

2. **Message Routing Performance**
   ```python
   # In the response:
   "router": {
       "pending_messages": 0,
       "circuit_breakers_open": 0,
       "delivery_tracking_size": 100
   }
   ```

3. **Connection Health**
   ```python
   # Stale connections cleaned
   # Orphaned connections recovered
   # Failed deliveries
   ```

### Debugging Tools

1. **Check specific connection:**
   ```python
   GET /api/v1/connection-status/{session_id}
   ```

2. **View all connections:**
   ```python
   GET /api/v1/worker/pool/debug
   ```

3. **Force health check:**
   ```python
   POST /api/v1/worker/pool/health-check
   ```

## Rollback Plan

If issues occur at any phase:

1. **Phase 1-2**: No impact, new code is not active
2. **Phase 3**: Re-enable sticky sessions
3. **Phase 4**: Revert to using original handlers:
   ```python
   # In endpoints.py
   from backend.app.features.worker.service import (
       handle_control_websocket,
       handle_steps_websocket,
   )
   ```

## Performance Considerations

### Expected Impact

- **Latency**: +1-2ms per message (Redis round-trip)
- **Throughput**: Can handle 10,000+ concurrent connections
- **Memory**: ~1KB per connection in Redis
- **CPU**: Minimal increase (<5%)

### Optimization Tips

1. **Use Redis Cluster** for >10,000 connections
2. **Enable Redis pipelining** for batch operations
3. **Tune health check intervals** based on load
4. **Monitor circuit breaker trips**

## Common Issues and Solutions

### Issue: Connections not registering
**Solution**: Check Redis connectivity and permissions

### Issue: Messages not delivered across processes
**Solution**: Verify Redis Pub/Sub is working:
```bash
redis-cli
> PUBSUB CHANNELS ws:*
```

### Issue: High latency on message delivery
**Solution**:
- Check Redis latency
- Reduce message size
- Use message batching

### Issue: Memory growth in Redis
**Solution**:
- Check for stale connections
- Verify TTLs are set correctly
- Run manual health check

## Testing Checklist

- [ ] Single instance works with new code
- [ ] Registry tracks connections correctly
- [ ] Messages route between processes
- [ ] Connection recovery works
- [ ] Health checks clean up stale connections
- [ ] Performance meets requirements
- [ ] Monitoring shows expected metrics
- [ ] Rollback procedure tested

## Future Enhancements

1. **Connection Migration**: Move WebSocket connections between processes
2. **Advanced Load Balancing**: Route based on connection count
3. **Message Persistence**: Store critical messages for guaranteed delivery
4. **WebSocket Compression**: Reduce bandwidth usage
5. **Connection Pooling**: Reuse connections for efficiency
