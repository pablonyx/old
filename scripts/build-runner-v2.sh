#!/bin/bash
set -e

# Parse command line arguments
while [[ $# -gt 0 ]]; do
  case $1 in
    --push)
      PUSH_TO_ECR=true
      shift
      ;;
    --platform)
      PLATFORM="$2"
      shift 2
      ;;
    *)
      echo "Unknown option: $1"
      echo "Usage: $0 [--push] [--platform linux/arm64]"
      exit 1
      ;;
  esac
done

# Default platform (ARM64 for production)
PLATFORM=${PLATFORM:-"linux/arm64"}

# ECR configuration
ECR_REGISTRY="157466816238.dkr.ecr.us-west-1.amazonaws.com"
ECR_REPO="test-runner"
AWS_REGION="us-west-1"

echo "🏗️ Building runner-v2 image..."
echo "Platform: $PLATFORM"

# Create a dedicated builder for ARM64 if needed
if [[ "$PLATFORM" == "linux/arm64" ]]; then
  echo "📦 Setting up ARM64 builder..."
  if ! docker buildx ls | grep -q "runner-builder"; then
    docker buildx create --name runner-builder --use --platform linux/arm64
  else
    docker buildx use runner-builder
  fi
fi

# Build the image
echo "🔨 Building runner-v2:latest..."
if [[ "$PLATFORM" == "linux/arm64" ]]; then
  # Use buildx for ARM64
  docker buildx build \
    --platform "$PLATFORM" \
    --provenance=false \
    -t runner-v2:latest \
    -f runner-v2/Dockerfile \
    --load \
    .
else
  # Regular build for x86_64
  docker build \
    -t runner-v2:latest \
    -f runner-v2/Dockerfile \
    .
fi

echo "✅ Local image built: runner-v2:latest"

# Push to ECR if requested
if [[ "$PUSH_TO_ECR" == "true" ]]; then
  echo "🚀 Pushing to ECR..."
  
  # Login to ECR
  echo "🔐 Logging into ECR..."
  aws ecr get-login-password --region "$AWS_REGION" | \
    docker login --username AWS --password-stdin "$ECR_REGISTRY"
  
  # Tag for ECR
  docker tag runner-v2:latest "$ECR_REGISTRY/$ECR_REPO:latest"
  docker tag runner-v2:latest "$ECR_REGISTRY/$ECR_REPO:v2"
  
  # Push to ECR
  if [[ "$PLATFORM" == "linux/arm64" ]]; then
    # Use buildx for ARM64 push
    docker buildx build \
      --platform "$PLATFORM" \
      --provenance=false \
      -t "$ECR_REGISTRY/$ECR_REPO:latest" \
      -t "$ECR_REGISTRY/$ECR_REPO:v2" \
      -f runner-v2/Dockerfile \
      --push \
      .
  else
    docker push "$ECR_REGISTRY/$ECR_REPO:latest"
    docker push "$ECR_REGISTRY/$ECR_REPO:v2"
  fi
  
  echo "✅ Pushed to ECR: $ECR_REGISTRY/$ECR_REPO:latest"
  echo "✅ Pushed to ECR: $ECR_REGISTRY/$ECR_REPO:v2"
fi

echo "🎉 Build complete!"
echo ""
echo "Next steps:"
if [[ "$PUSH_TO_ECR" != "true" ]]; then
  echo "  • To push to ECR: $0 --push"
fi
echo "  • Update RUNNER_VERSION=v2 in your environment"
echo "  • For ECS: Update task definition to use the new image"
echo "  • For local: The container manager will now use runner-v2:latest"