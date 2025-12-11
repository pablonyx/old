#!/bin/bash
# Setup script for ECS Simulator (LocalStack Community alternative)
# This script initializes the ECS simulator data in Redis

set -euo pipefail

echo "🚀 Setting up ECS Simulator for LocalStack Community..."

# Check dependencies
command -v redis-cli >/dev/null 2>&1 || { echo "❌ redis-cli is required but not installed. Please install Redis."; exit 1; }
command -v docker >/dev/null 2>&1 || { echo "❌ docker is required but not installed. Please install Docker."; exit 1; }

# Configuration
CLUSTER_NAME=${CLUSTER:-keystone-cluster-local}
TASK_DEF_NAME=${RUNNER_TASK_DEF:-test-runner-local}

echo "📋 Configuration:"
echo "  - Cluster Name: $CLUSTER_NAME"
echo "  - Task Definition: $TASK_DEF_NAME"

# Check if Redis is running
echo "🔍 Checking Redis connection..."
redis-cli ping > /dev/null 2>&1
if [ $? -ne 0 ]; then
    echo "❌ Redis is not running. Please start Redis first."
    exit 1
fi
echo "✅ Redis is running"

# Initialize ECS cluster in Redis
echo "🏗️  Creating simulated ECS cluster: $CLUSTER_NAME"
redis-cli HSET "localstack:ecs:clusters" "$CLUSTER_NAME" "{\"clusterArn\":\"arn:aws:ecs:us-east-1:123456789012:cluster/$CLUSTER_NAME\",\"clusterName\":\"$CLUSTER_NAME\",\"status\":\"ACTIVE\",\"registeredContainerInstancesCount\":0,\"runningTasksCount\":0,\"pendingTasksCount\":0,\"activeServicesCount\":0,\"createdAt\":$(date +%s)}" > /dev/null

# Create task definition
echo "📝 Creating task definition: $TASK_DEF_NAME"
TASK_DEF_JSON=$(cat <<EOF
{
  "taskDefinitionArn": "arn:aws:ecs:us-east-1:123456789012:task-definition/$TASK_DEF_NAME:1",
  "family": "$TASK_DEF_NAME",
  "revision": 1,
  "containerDefinitions": [
    {
      "name": "runner",
      "image": "runner-v2:latest",
      "essential": true,
      "portMappings": [
        {
          "containerPort": 9222,
          "protocol": "tcp"
        }
      ],
      "environment": [
        {
          "name": "CONTAINER",
          "value": "true"
        }
      ]
    }
  ],
  "status": "ACTIVE",
  "compatibilities": ["FARGATE"],
  "requiresCompatibilities": ["FARGATE"],
  "cpu": "512",
  "memory": "2048",
  "networkMode": "awsvpc"
}
EOF
)

# Store task definition in Redis
redis-cli HSET "localstack:ecs:task_definitions" "$TASK_DEF_NAME" "$TASK_DEF_JSON" > /dev/null
redis-cli HSET "localstack:ecs:task_definitions" "$TASK_DEF_NAME:1" "$TASK_DEF_JSON" > /dev/null

echo "✅ Task definition registered"

# Build runner image if it doesn't exist
echo "🐳 Checking runner image..."
if ! docker images | grep -q "runner-v2.*latest"; then
    echo "📦 Building runner-v2 image..."
    cd runner-v2
    docker build -t runner-v2:latest .
    cd ..
else
    echo "✅ Runner image already exists"
fi

# Clean up any existing ECS simulator containers
echo "🧹 Cleaning up existing simulator containers..."
docker ps -a | grep "ecs-local-" | awk '{print $1}' | xargs -r docker rm -f 2>/dev/null || true

echo ""
echo "🎉 ECS Simulator setup complete!"
echo ""
echo "To start using the ECS simulator:"
echo "  1. Make sure Redis is running: redis-server"
echo "  2. Run this setup script: ./scripts/setup-ecs-simulator.sh"
echo "  3. Start the backend with: cd backend && source .env.localstack && uvicorn app.main:app --reload"
echo ""
echo "The platform will now use the ECS simulator when CONTAINER_MODE=localstack"
echo ""
echo "Note: This simulator uses regular Docker containers to emulate ECS behavior"
echo "      since ECS is not available in LocalStack Community edition."
