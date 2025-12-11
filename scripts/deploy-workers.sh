#!/bin/bash
set -e

# Configuration
AWS_ACCOUNT_ID="157466816238"
AWS_REGION="us-west-1"
ECR_REPOSITORY="celery-worker"
IMAGE_TAG="${1:-latest}"

echo "🚀 Deploying Celery workers..."

# Build the worker image
echo "📦 Building worker Docker image..."
docker build -f backend/Dockerfile.worker -t ${ECR_REPOSITORY}:${IMAGE_TAG} .

# Login to ECR
echo "🔐 Logging into ECR..."
aws ecr get-login-password --region ${AWS_REGION} | docker login --username AWS --password-stdin ${AWS_ACCOUNT_ID}.dkr.ecr.${AWS_REGION}.amazonaws.com

# Tag and push image
echo "📤 Pushing image to ECR..."
docker tag ${ECR_REPOSITORY}:${IMAGE_TAG} ${AWS_ACCOUNT_ID}.dkr.ecr.${AWS_REGION}.amazonaws.com/${ECR_REPOSITORY}:${IMAGE_TAG}
docker push ${AWS_ACCOUNT_ID}.dkr.ecr.${AWS_REGION}.amazonaws.com/${ECR_REPOSITORY}:${IMAGE_TAG}

# Update ECS services (if they exist)
echo "🔄 Updating ECS services..."
aws ecs update-service --cluster keystone-cluster --service celery-runs-worker --force-new-deployment --region ${AWS_REGION} 2>/dev/null || echo "Service celery-runs-worker not found"
aws ecs update-service --cluster keystone-cluster --service celery-suite-runs-worker --force-new-deployment --region ${AWS_REGION} 2>/dev/null || echo "Service celery-suite-runs-worker not found"

echo "✅ Deployment complete!"
