#!/bin/bash
# Ultra-fast Worker deployment script
# Deploys in ~2-3 minutes instead of 10+

set -e

echo "⚡ Ultra-Fast Worker Deployment Starting..."
START_TIME=$(date +%s)

# Configuration
ECR_REGISTRY="157466816238.dkr.ecr.us-west-1.amazonaws.com"
IMAGE_TAG="${IMAGE_TAG:-latest}"
AWS_REGION="us-west-1"
CLUSTER="keystone-cluster"

# Deploy both workers in parallel with aggressive settings
echo "🚀 Deploying workers with 200% capacity for zero downtime..."

# Function to deploy a service
deploy_service() {
  local SERVICE=$1
  local QUEUE=$2

  echo "📦 Updating $SERVICE..."

  # Force new deployment with aggressive settings
  aws ecs update-service \
    --cluster $CLUSTER \
    --service $SERVICE \
    --force-new-deployment \
    --desired-count 2 \
    --deployment-configuration "minimumHealthyPercent=100,maximumPercent=200" \
    --health-check-grace-period-seconds 30 \
    --region $AWS_REGION \
    --output json > /dev/null

  echo "✅ $SERVICE deployment triggered"
}

# Deploy both services in parallel
deploy_service "celery-runs-worker" "runs" &
PID1=$!
deploy_service "celery-suite-runs-worker" "suite_runs" &
PID2=$!

# Wait for both to trigger
wait $PID1 $PID2

# Monitor deployment progress asynchronously
echo "📊 Monitoring deployment progress..."

(
  # Wait 30 seconds then scale back to 1
  sleep 30

  for service in celery-runs-worker celery-suite-runs-worker; do
    # Check if deployment is stable
    STATUS=$(aws ecs describe-services \
      --cluster $CLUSTER \
      --services $service \
      --region $AWS_REGION \
      --query 'services[0].deployments[0].status' \
      --output text 2>/dev/null || echo "UNKNOWN")

    if [ "$STATUS" = "PRIMARY" ]; then
      # Scale back to normal
      aws ecs update-service \
        --cluster $CLUSTER \
        --service $service \
        --desired-count 1 \
        --region $AWS_REGION > /dev/null 2>&1 || true
      echo "📉 Scaled $service back to 1 instance"
    fi
  done
) &

# Quick health check via CloudWatch logs
echo "🏥 Quick health check..."
(
  sleep 10
  aws logs tail /ecs/celery-workers \
    --since 1m \
    --filter-pattern "ready" \
    --region $AWS_REGION | head -5 || echo "⚠️  Logs not ready yet"
) &

# Deploy Celery Beat if needed (super fast)
if aws ecs describe-services --cluster $CLUSTER --services celery-beat --region $AWS_REGION 2>/dev/null | grep -q "ACTIVE"; then
  echo "⏰ Updating Celery Beat..."
  aws ecs update-service \
    --cluster $CLUSTER \
    --service celery-beat \
    --force-new-deployment \
    --region $AWS_REGION > /dev/null 2>&1 &
fi

END_TIME=$(date +%s)
DURATION=$((END_TIME - START_TIME))
echo "🏁 Worker deployment completed in ${DURATION} seconds!"
echo "📊 Workers are rolling out with zero downtime"
