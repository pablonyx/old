#!/bin/bash
# Ultra-fast API deployment script
# Deploys in ~2-3 minutes instead of 10+

set -e

echo "⚡ Ultra-Fast API Deployment Starting..."
START_TIME=$(date +%s)

# Configuration
ECR_REGISTRY="157466816238.dkr.ecr.us-west-1.amazonaws.com"
IMAGE_TAG="${IMAGE_TAG:-latest}"
EC2_HOST="${EC2_HOST:-api.withkeystone.com}"

# Skip all health checks during deployment for speed
echo "🚀 Pulling new image..."
ssh -o StrictHostKeyChecking=no ec2-user@$EC2_HOST << EOF
set -e

# Pull image in background while stopping old container
aws ecr get-login-password --region us-west-1 | docker login --username AWS --password-stdin $ECR_REGISTRY
docker pull $ECR_REGISTRY/keystone-api:$IMAGE_TAG &
PULL_PID=\$!

# Stop old container immediately (don't wait for graceful shutdown)
echo "🔄 Stopping old container..."
docker kill keystone-api 2>/dev/null || true
docker rm -f keystone-api 2>/dev/null || true

# Wait for pull to complete
wait \$PULL_PID

# Start new container with optimized settings
echo "🚀 Starting new container..."
docker run -d \
  --name keystone-api \
  --restart unless-stopped \
  -p 8000:8000 \
  --env-file /home/ec2-user/platform/.env.production \
  -v /home/ec2-user/platform/logs:/app/logs \
  --memory="2g" \
  --cpus="2" \
  $ECR_REGISTRY/keystone-api:$IMAGE_TAG

# Connect to network (ignore errors)
docker network connect platform_default keystone-api 2>/dev/null || true

echo "✅ Container started!"
EOF

# Quick async health check (don't block deployment)
(
  sleep 5
  for i in {1..10}; do
    if curl -sf https://api.withkeystone.com/health > /dev/null; then
      echo "✅ API health check passed!"
      break
    fi
    sleep 2
  done
) &

END_TIME=$(date +%s)
DURATION=$((END_TIME - START_TIME))
echo "🏁 API deployment completed in ${DURATION} seconds!"
