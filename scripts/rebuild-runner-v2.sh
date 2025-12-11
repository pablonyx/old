#!/bin/bash
set -e

echo "🔨 Building runner-v2 with frame streaming fixes..."

# Get AWS account ID and region
AWS_ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)
AWS_REGION="us-west-1"
ECR_REPO="${AWS_ACCOUNT_ID}.dkr.ecr.${AWS_REGION}.amazonaws.com/test-runner"

# Login to ECR
echo "🔐 Logging into ECR..."
aws ecr get-login-password --region ${AWS_REGION} | docker login --username AWS --password-stdin ${ECR_REPO}

# Create ARM64 builder if not exists
if ! docker buildx ls | grep -q "arm64-builder"; then
    echo "🏗️ Creating ARM64 builder..."
    docker buildx create --name arm64-builder --platform linux/arm64 --use
else
    echo "✅ Using existing ARM64 builder"
    docker buildx use arm64-builder
fi

# Build and push the image
echo "🚀 Building and pushing runner-v2 image..."
docker buildx build \
    --platform linux/arm64 \
    --provenance=false \
    -t ${ECR_REPO}:latest \
    -t ${ECR_REPO}:runner-v2-latest \
    -f runner-v2/Dockerfile \
    --push \
    .

echo "✅ Runner-v2 image built and pushed successfully!"

# Update the active task definition in Redis
echo "🔄 Updating active task definition..."
ssh ec2-user@api.withkeystone.com "docker exec keystone-api python3 -c \"
import redis
r = redis.Redis(host='keystone-redis.vpo9py.0001.usw1.cache.amazonaws.com', port=6379, decode_responses=True)
# Get latest task definition revision
import boto3
ecs = boto3.client('ecs', region_name='us-west-1')
response = ecs.describe_task_definition(taskDefinition='test-runner')
latest_revision = response['taskDefinition']['revision']
task_def_arn = f'test-runner:{latest_revision}'
r.set('runner:active_task_def', task_def_arn)
print(f'Updated active task definition to: {task_def_arn}')
\""

# Refresh the warm pool to use new image
echo "♻️ Refreshing warm pool..."
curl -X POST https://api.withkeystone.com/api/v1/worker/pool/refresh || echo "Note: Pool refresh endpoint may not be available"

echo "✨ Done! The runner-v2 image has been updated with frame streaming fixes."
echo "📝 Changes applied:"
echo "   - Runner waits for start_screencast command before streaming frames"
echo "   - Handles stop_screencast to stop frame streaming"
echo "   - Sends initial frame immediately when streaming starts"
echo "   - Responds to get_initial_state with frame + DOM snapshot"
