#!/bin/bash
set -e

AWS_REGION="us-west-2"
AWS_ACCOUNT_ID="157466816238"

echo "🏗️  Setting up Celery worker infrastructure..."

# Create ECR repository
echo "📦 Creating ECR repository..."
aws ecr create-repository --repository-name celery-worker --region ${AWS_REGION} 2>/dev/null || echo "ECR repository already exists"

# Create CloudWatch log group
echo "📝 Creating CloudWatch log group..."
aws logs create-log-group --log-group-name /ecs/celery-workers --region ${AWS_REGION} 2>/dev/null || echo "Log group already exists"

# Create ECS cluster
echo "🔧 Creating ECS cluster..."
aws ecs create-cluster --cluster-name workers-cluster --region ${AWS_REGION} 2>/dev/null || echo "Cluster already exists"

# Register task definitions
echo "📋 Registering task definitions..."
aws ecs register-task-definition --cli-input-json file://ecs/celery-runs-worker-task-def.json --region ${AWS_REGION}
aws ecs register-task-definition --cli-input-json file://ecs/celery-suite-runs-worker-task-def.json --region ${AWS_REGION}

echo "✅ Infrastructure setup complete!"
echo ""
echo "Next steps:"
echo "1. Build and push worker image: ./scripts/deploy-workers.sh"
echo "2. Create ECS services (see scripts/create-ecs-services.sh)"
echo "3. Set up autoscaling (see scripts/setup-autoscaling.sh)"
