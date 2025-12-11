#!/usr/bin/env bash
set -euo pipefail

# Build Runner v2 Docker image

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"

# Default values
REGISTRY="${DOCKER_REGISTRY:-}"
IMAGE_NAME="${IMAGE_NAME:-runner}"
IMAGE_TAG="${IMAGE_TAG:-v2}"
BUILD_ARGS=""

# Colors
GREEN='\033[0;32m'
BLUE='\033[0;34m'
NC='\033[0m'

echo -e "${BLUE}Building Runner v2 Docker image...${NC}"
echo "Project root: $PROJECT_ROOT"
echo "Image: ${REGISTRY:+$REGISTRY/}${IMAGE_NAME}:${IMAGE_TAG}"

# Add build args if Redis URL is set
if [ -n "${REDIS_URL:-}" ]; then
    BUILD_ARGS="--build-arg REDIS_URL=$REDIS_URL"
fi

# Build from parent directory (to access pnpm workspace files)
cd "$PROJECT_ROOT"

# Build the image
docker build \
    -f runner-v2/Dockerfile \
    -t "${IMAGE_NAME}:${IMAGE_TAG}" \
    $BUILD_ARGS \
    .

# Tag with registry if specified
if [ -n "$REGISTRY" ]; then
    docker tag "${IMAGE_NAME}:${IMAGE_TAG}" "${REGISTRY}/${IMAGE_NAME}:${IMAGE_TAG}"
    echo -e "${GREEN}✓ Tagged as ${REGISTRY}/${IMAGE_NAME}:${IMAGE_TAG}${NC}"
fi

echo -e "${GREEN}✓ Build complete!${NC}"

# Show image info
docker images | grep -E "REPOSITORY|${IMAGE_NAME}.*${IMAGE_TAG}"

echo -e "\n${BLUE}To run the image:${NC}"
echo "  docker run -p 9222:9222 -e HEADLESS=true ${IMAGE_NAME}:${IMAGE_TAG}"

echo -e "\n${BLUE}To push to registry:${NC}"
echo "  docker push ${REGISTRY:+$REGISTRY/}${IMAGE_NAME}:${IMAGE_TAG}"
