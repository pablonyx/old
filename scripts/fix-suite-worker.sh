#!/bin/bash
set -e

echo "🔧 Fixing celery-suite-runs-worker task definition..."

# Register new task definition without the RUNNER_API_KEY secret
aws ecs register-task-definition \
  --cli-input-json file://ecs/celery-suite-runs-worker-task-def.json \
  --region us-west-1

echo "✅ New task definition registered"

# Update the service to use the new task definition
echo "🔄 Updating celery-suite-runs-worker service..."
aws ecs update-service \
  --cluster keystone-cluster \
  --service celery-suite-runs-worker \
  --force-new-deployment \
  --region us-west-1 \
  --output json > /dev/null

echo "✅ Service updated with new task definition"
echo ""
echo "⏳ The service will take a few minutes to deploy the new task."
echo "   Monitor progress with: make worker-status"
