#!/bin/bash
# Script to fix Redis connection exhaustion issue

echo "=== Redis Connection Fix Script ==="
echo "This script will help resolve the 'Too many connections' Redis error"
echo

# Step 1: Check current Redis connections
echo "1. Checking current Redis connections..."
aws elasticache describe-cache-clusters \
    --cache-cluster-id keystone-redis \
    --region us-west-1 \
    --show-cache-node-info \
    --query 'CacheClusters[0].CacheNodes[0].Endpoint.Address' \
    --output text

REDIS_ENDPOINT=$(aws elasticache describe-cache-clusters \
    --cache-cluster-id keystone-redis \
    --region us-west-1 \
    --show-cache-node-info \
    --query 'CacheClusters[0].CacheNodes[0].Endpoint.Address' \
    --output text)

# Step 2: Force restart ECS services to clear connections
echo
echo "2. Restarting ECS services to clear stale connections..."

# Restart API service
echo "   - Restarting API service..."
aws ecs update-service \
    --cluster keystone-cluster \
    --service keystone-api \
    --force-new-deployment \
    --region us-west-1

# Restart Celery workers
echo "   - Restarting Celery workers..."
aws ecs update-service \
    --cluster keystone-cluster \
    --service keystone-celery-worker \
    --force-new-deployment \
    --region us-west-1

# Restart Celery beat
echo "   - Restarting Celery beat..."
aws ecs update-service \
    --cluster keystone-cluster \
    --service keystone-celery-beat \
    --force-new-deployment \
    --region us-west-1

echo
echo "3. Services are restarting. This will take 2-3 minutes."
echo "   Monitor the deployment status in AWS ECS console."

# Step 4: Check Redis info after restart
echo
echo "4. To verify fix, run this command after services restart:"
echo "   redis-cli -h $REDIS_ENDPOINT info clients"
echo
echo "   Look for 'connected_clients' - it should be much lower than before."
