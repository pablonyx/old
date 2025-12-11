#!/bin/bash
# Monitor warm pool on production server
# Run this on the EC2 instance

echo "=== WARM POOL MONITOR (Production) ==="
echo "Checking pool status every second..."
echo "Press Ctrl+C to stop"
echo

# Function to get pool status
check_pool() {
    IDLE=$(docker exec keystone-api redis-cli LLEN warm_pool:idle 2>/dev/null)
    INUSE=$(docker exec keystone-api redis-cli SCARD warm_pool:in_use 2>/dev/null)

    # Handle errors - default to 0 if command fails
    IDLE=${IDLE:-0}
    INUSE=${INUSE:-0}

    # Only do arithmetic if we have valid numbers
    if [[ "$IDLE" =~ ^[0-9]+$ ]] && [[ "$INUSE" =~ ^[0-9]+$ ]]; then
        TOTAL=$((IDLE + INUSE))
    else
        TOTAL="?"
    fi

    echo "[$(date '+%H:%M:%S')] Idle: $IDLE | In-Use: $INUSE | Total: $TOTAL"
}

# Function to get detailed in-use info
check_inuse_detail() {
    echo "[$(date '+%H:%M:%S')] In-Use Set Members:"
    docker exec keystone-api redis-cli SMEMBERS warm_pool:in_use 2>/dev/null | while read -r line; do
        if [ ! -z "$line" ]; then
            # Try to extract sessionId using grep
            SESSION_ID=$(echo "$line" | grep -o '"sessionId":"[^"]*"' | cut -d'"' -f4)
            WARM_ID=$(echo "$line" | grep -o '"warm_runner_id":"[^"]*"' | cut -d'"' -f4)
            if [ ! -z "$SESSION_ID" ]; then
                echo "  - Session: $SESSION_ID"
                if [ ! -z "$WARM_ID" ]; then
                    echo "    Warm ID: $WARM_ID"
                fi
            fi
        fi
    done
}

# Initial state
echo "Initial state:"
check_pool
check_inuse_detail
echo "---"

# Get initial values for comparison
LAST_IDLE=$(docker exec keystone-api redis-cli LLEN warm_pool:idle 2>/dev/null)
LAST_INUSE=$(docker exec keystone-api redis-cli SCARD warm_pool:in_use 2>/dev/null)
LAST_IDLE=${LAST_IDLE:-0}
LAST_INUSE=${LAST_INUSE:-0}

# Monitor for changes
while true; do
    sleep 1

    CURRENT_IDLE=$(docker exec keystone-api redis-cli LLEN warm_pool:idle 2>/dev/null)
    CURRENT_INUSE=$(docker exec keystone-api redis-cli SCARD warm_pool:in_use 2>/dev/null)
    CURRENT_IDLE=${CURRENT_IDLE:-0}
    CURRENT_INUSE=${CURRENT_INUSE:-0}

    # Check if there was a change (only if we have valid numbers)
    if [[ "$CURRENT_IDLE" =~ ^[0-9]+$ ]] && [[ "$LAST_IDLE" =~ ^[0-9]+$ ]] && \
       [[ "$CURRENT_INUSE" =~ ^[0-9]+$ ]] && [[ "$LAST_INUSE" =~ ^[0-9]+$ ]]; then

        if [ "$CURRENT_IDLE" != "$LAST_IDLE" ] || [ "$CURRENT_INUSE" != "$LAST_INUSE" ]; then
            echo
            echo "🚨 POOL CHANGED!"
            check_pool

            # If in-use decreased, show details
            if [ "$CURRENT_INUSE" -lt "$LAST_INUSE" ]; then
                echo "⚠️  IN-USE SET DECREASED!"
                check_inuse_detail
                echo
                echo "CHECK LOGS: docker logs keystone-api | grep DEBUG_RUNNER | tail -20"
            fi

            echo "---"

            LAST_IDLE=$CURRENT_IDLE
            LAST_INUSE=$CURRENT_INUSE
        fi
    fi
done
