#!/bin/bash
# Quick production debugging commands
# Run these directly on the EC2 instance

echo "=== QUICK WARM POOL CHECK ==="
echo

# 1. Current pool status
echo "1. Current Pool Status:"
docker exec keystone-api redis-cli LLEN warm_pool:idle | xargs echo "   Idle runners:"
docker exec keystone-api redis-cli SCARD warm_pool:in_use | xargs echo "   In-use runners:"
echo

# 2. What's in the in-use set?
echo "2. In-Use Set Contents:"
docker exec keystone-api redis-cli SMEMBERS warm_pool:in_use | while read line; do
    if [ ! -z "$line" ]; then
        # Extract sessionId using sed
        session_id=$(echo "$line" | sed -n 's/.*"sessionId":"\([^"]*\)".*/\1/p')
        warm_id=$(echo "$line" | sed -n 's/.*"warm_runner_id":"\([^"]*\)".*/\1/p')
        if [ ! -z "$session_id" ]; then
            echo "   - Session: $session_id, Warm ID: $warm_id"
        fi
    fi
done
echo

# 3. Recent DEBUG_RUNNER logs (last 10)
echo "3. Recent DEBUG_RUNNER Logs:"
docker logs keystone-api 2>&1 | grep "DEBUG_RUNNER" | tail -10
echo

# 4. Check for active WebSocket connections
echo "4. Active WebSocket Connections:"
docker exec keystone-api redis-cli KEYS "ws:control:*" | wc -l | xargs echo "   Control connections:"
docker exec keystone-api redis-cli KEYS "ws:steps:*" | wc -l | xargs echo "   Steps connections:"
echo

echo "=== END OF CHECK ==="
echo
echo "For real-time monitoring, run:"
echo "  docker exec -it keystone-api python scripts/prod_debug_pool.py"
echo
echo "For detailed logs, run:"
echo "  docker logs -f keystone-api 2>&1 | grep DEBUG_RUNNER"
