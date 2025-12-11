#!/bin/bash
# Setup script for LocalStack ECS resources
# This script creates the necessary ECS resources in LocalStack for local development

set -euo pipefail

echo "🚀 Setting up LocalStack ECS resources..."

# Check dependencies
command -v aws >/dev/null 2>&1 || { echo "❌ aws CLI is required but not installed. Please install AWS CLI."; exit 1; }
command -v curl >/dev/null 2>&1 || { echo "❌ curl is required but not installed. Please install curl."; exit 1; }
command -v docker >/dev/null 2>&1 || { echo "❌ docker is required but not installed. Please install Docker."; exit 1; }

# Configuration
LOCALSTACK_ENDPOINT=${LOCALSTACK_ENDPOINT:-http://localhost:4566}
AWS_REGION=${AWS_REGION:-us-east-1}
CLUSTER_NAME=${CLUSTER:-keystone-cluster-local}
TASK_DEF_NAME=${RUNNER_TASK_DEF:-test-runner-local}
SUBNET_ID=${FARGATE_SUBNET:-subnet-local-1}
SECURITY_GROUP_ID=${FARGATE_SG:-sg-local-1}

# Set AWS credentials for LocalStack
export AWS_ACCESS_KEY_ID=test
export AWS_SECRET_ACCESS_KEY=test
export AWS_DEFAULT_REGION=$AWS_REGION

# Common AWS CLI options for LocalStack
AWS_OPTS="--endpoint-url $LOCALSTACK_ENDPOINT --region $AWS_REGION"

echo "📋 Configuration:"
echo "  - LocalStack Endpoint: $LOCALSTACK_ENDPOINT"
echo "  - AWS Region: $AWS_REGION"
echo "  - Cluster Name: $CLUSTER_NAME"
echo "  - Task Definition: $TASK_DEF_NAME"
echo "  - Subnet ID: $SUBNET_ID"
echo "  - Security Group ID: $SECURITY_GROUP_ID"

# Wait for LocalStack to be ready
echo "⏳ Waiting for LocalStack to be ready..."
until curl -s $LOCALSTACK_ENDPOINT/_localstack/health | grep -q '"ecs": "available"'; do
    echo "  Waiting for ECS service..."
    sleep 2
done
echo "✅ LocalStack is ready!"

# Create VPC resources (if needed)
echo "🌐 Creating VPC resources..."
# LocalStack doesn't require real VPC resources, but we create them for consistency
aws ec2 create-vpc $AWS_OPTS --cidr-block 10.0.0.0/16 --tag-specifications "ResourceType=vpc,Tags=[{Key=Name,Value=localstack-vpc}]" 2>/dev/null || true
VPC_ID=$(aws ec2 describe-vpcs $AWS_OPTS --filters "Name=tag:Name,Values=localstack-vpc" --query 'Vpcs[0].VpcId' --output text)

# Create subnet
aws ec2 create-subnet $AWS_OPTS --vpc-id $VPC_ID --cidr-block 10.0.1.0/24 --tag-specifications "ResourceType=subnet,Tags=[{Key=Name,Value=$SUBNET_ID}]" 2>/dev/null || true

# Create security group
aws ec2 create-security-group $AWS_OPTS --group-name $SECURITY_GROUP_ID --description "LocalStack ECS Security Group" --vpc-id $VPC_ID 2>/dev/null || true

# Create ECS cluster
echo "🏗️  Creating ECS cluster: $CLUSTER_NAME"
aws ecs create-cluster $AWS_OPTS --cluster-name $CLUSTER_NAME 2>/dev/null || echo "  Cluster already exists"

# Create task definition
echo "📝 Creating task definition: $TASK_DEF_NAME"
cat > /tmp/task-definition.json <<EOF
{
  "family": "$TASK_DEF_NAME",
  "networkMode": "awsvpc",
  "requiresCompatibilities": ["FARGATE"],
  "cpu": "512",
  "memory": "2048",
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
      ],
      "logConfiguration": {
        "logDriver": "awslogs",
        "options": {
          "awslogs-group": "/ecs/test-runner",
          "awslogs-region": "$AWS_REGION",
          "awslogs-stream-prefix": "ecs"
        }
      }
    }
  ]
}
EOF

# Create log group
echo "📊 Creating CloudWatch log group..."
aws logs create-log-group $AWS_OPTS --log-group-name /ecs/test-runner 2>/dev/null || echo "  Log group already exists"

# Register task definition
aws ecs register-task-definition $AWS_OPTS --cli-input-json file:///tmp/task-definition.json > /dev/null
echo "✅ Task definition registered"

# Clean up
rm -f /tmp/task-definition.json

# Test the setup
echo "🧪 Testing ECS setup..."
CLUSTERS=$(aws ecs list-clusters $AWS_OPTS --query 'clusterArns' --output text)
if echo "$CLUSTERS" | grep -q "$CLUSTER_NAME"; then
    echo "✅ ECS cluster is ready!"
else
    echo "❌ ECS cluster not found!"
    exit 1
fi

TASK_DEFS=$(aws ecs list-task-definitions $AWS_OPTS --family-prefix $TASK_DEF_NAME --query 'taskDefinitionArns' --output text)
if [ -n "$TASK_DEFS" ]; then
    echo "✅ Task definition is ready!"
else
    echo "❌ Task definition not found!"
    exit 1
fi

echo ""
echo "🎉 LocalStack ECS setup complete!"
echo ""
echo "To start using LocalStack ECS mode:"
echo "  1. Start LocalStack: docker run -d -p 4566:4566 localstack/localstack"
echo "  2. Run this setup script: ./scripts/setup-localstack-ecs.sh"
echo "  3. Start the backend with: cd backend && source .env.localstack && uvicorn app.main:app --reload"
echo ""
echo "The platform will now use LocalStack for ECS operations when CONTAINER_MODE=localstack"
