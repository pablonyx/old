#!/bin/bash
# Monitor Redis connections after fix

echo "=== Redis Connection Monitor ==="
echo

# Get Redis endpoint
REDIS_ENDPOINT=$(aws elasticache describe-cache-clusters \
    --cache-cluster-id keystone-redis \
    --region us-west-1 \
    --show-cache-node-info \
    --query 'CacheClusters[0].CacheNodes[0].Endpoint.Address' \
    --output text)

echo "Redis Endpoint: $REDIS_ENDPOINT"
echo

# Function to check connections
check_connections() {
    echo "Checking Redis connections at $(date)..."

    # Use redis-cli to get connection info
    redis-cli -h $REDIS_ENDPOINT -p 6379 <<EOF
INFO clients
EOF

    echo
    echo "Key metrics to watch:"
    echo "- connected_clients: Should be < 200 (current limit)"
    echo "- blocked_clients: Should be 0 or very low"
    echo "- client_recent_max_input_buffer: Should be reasonable"
    echo
}

# Check every 30 seconds for 5 minutes
for i in {1..10}; do
    check_connections

    if [ $i -lt 10 ]; then
        echo "Waiting 30 seconds before next check..."
        sleep 30
        echo "-----------------------------------"
    fi
done

echo
echo "=== Additional Monitoring Commands ==="
echo
echo "1. Watch connections in real-time:"
echo "   watch -n 5 'redis-cli -h $REDIS_ENDPOINT info clients | grep connected_clients'"
echo
echo "2. List all client connections:"
echo "   redis-cli -h $REDIS_ENDPOINT CLIENT LIST"
echo
echo "3. Check ElastiCache metrics in CloudWatch:"
echo "   - CurrConnections"
echo "   - NewConnections"
echo "   - NetworkBytesIn/Out"
echo
echo "4. Check application logs for Redis errors:"
echo "   aws logs tail /ecs/keystone-api --follow --filter-pattern 'redis'"
