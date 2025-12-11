#!/bin/bash
# Update Redis maxclients parameter in ElastiCache

echo "=== Update Redis maxclients Configuration ==="
echo

# Step 1: Create a new parameter group with higher maxclients
echo "1. Creating new parameter group with increased maxclients..."

cat > /tmp/redis-params.json << EOF
{
    "ParameterNameValues": [
        {
            "ParameterName": "maxclients",
            "ParameterValue": "1000"
        },
        {
            "ParameterName": "timeout",
            "ParameterValue": "300"
        }
    ]
}
EOF

# Create new parameter group
aws elasticache create-cache-parameter-group \
    --cache-parameter-group-name keystone-redis-params-v2 \
    --cache-parameter-group-family redis7 \
    --description "Redis params with increased maxclients (1000)" \
    --region us-west-1

# Modify the parameter group
aws elasticache modify-cache-parameter-group \
    --cache-parameter-group-name keystone-redis-params-v2 \
    --parameter-name-values file:///tmp/redis-params.json \
    --region us-west-1

echo
echo "2. Applying new parameter group to Redis cluster..."
echo "   Note: This will cause a brief connection interruption."

# Apply to cluster
aws elasticache modify-cache-cluster \
    --cache-cluster-id keystone-redis \
    --cache-parameter-group-name keystone-redis-params-v2 \
    --apply-immediately \
    --region us-west-1

echo
echo "3. Parameter group updated. Redis will apply changes within a few minutes."
echo "   Monitor status with:"
echo "   aws elasticache describe-cache-clusters --cache-cluster-id keystone-redis --region us-west-1"

# Clean up
rm -f /tmp/redis-params.json
