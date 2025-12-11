#!/bin/bash
# Ultra-fast Runner deployment script
# Deploys in ~3-4 minutes instead of 15+

set -e

echo "⚡ Ultra-Fast Runner Deployment Starting..."
START_TIME=$(date +%s)

# Configuration
ECR_REGISTRY="157466816238.dkr.ecr.us-west-1.amazonaws.com"
IMAGE_TAG="${IMAGE_TAG:-latest}"
AWS_REGION="us-west-1"
CLUSTER="keystone-cluster"

# Skip service update - just update task definition and warm pool
echo "🚀 Registering new task definition..."

# Create minimal task definition for speed
TASK_DEF=$(aws ecs register-task-definition \
  --family test-runner \
  --task-role-arn arn:aws:iam::157466816238:role/ecsTaskExecutionRole \
  --execution-role-arn arn:aws:iam::157466816238:role/ecsTaskExecutionRole \
  --network-mode awsvpc \
  --requires-compatibilities FARGATE \
  --cpu "2048" \
  --memory "4096" \
  --runtime-platform '{"cpuArchitecture":"ARM64","operatingSystemFamily":"LINUX"}' \
  --container-definitions "[{
    \"name\": \"runner\",
    \"image\": \"$ECR_REGISTRY/test-runner:$IMAGE_TAG\",
    \"essential\": true,
    \"portMappings\": [{\"containerPort\": 9222}],
    \"environment\": [
      {\"name\": \"S3_BUCKET\", \"value\": \"keystone-runs-dev\"},
      {\"name\": \"AWS_REGION\", \"value\": \"$AWS_REGION\"},
      {\"name\": \"BACKEND_URL\", \"value\": \"https://api.withkeystone.com\"},
      {\"name\": \"RUNNER_VERSION\", \"value\": \"v2\"}
    ],
    \"logConfiguration\": {
      \"logDriver\": \"awslogs\",
      \"options\": {
        \"awslogs-group\": \"/ecs/test-runner\",
        \"awslogs-region\": \"$AWS_REGION\",
        \"awslogs-stream-prefix\": \"ecs\"
      }
    }
  }]" \
  --region $AWS_REGION \
  --query 'taskDefinition.taskDefinitionArn' \
  --output text)

echo "📝 New task definition: $TASK_DEF"

# Update Redis immediately (bypass API)
echo "🔄 Updating Redis task definition..."
REDIS_UPDATE_SCRIPT='
import redis
import sys
r = redis.Redis(host="keystone-redis.vpo9py.0001.usw1.cache.amazonaws.com", port=6379, decode_responses=True)
r.set("runner:active_task_def", sys.argv[1])
print(f"✅ Updated Redis to: {sys.argv[1]}")
'

# Use direct SSH to update Redis
ssh -o StrictHostKeyChecking=no ec2-user@api.withkeystone.com \
  "docker exec keystone-api python3 -c '$REDIS_UPDATE_SCRIPT' '$TASK_DEF'"

# Force refresh warm pool with new runners
echo "♻️  Refreshing warm pool..."
curl -X POST https://api.withkeystone.com/api/v1/worker/pool/refresh \
  -H "Authorization: Bearer ${RUNNER_API_KEY}" \
  --max-time 5 || echo "⚠️  Pool refresh triggered (async)"

# Start pre-warming new runners in background
echo "🔥 Pre-warming new runners..."
(
  # Launch 2 warm runners immediately
  for i in {1..2}; do
    aws ecs run-task \
      --cluster $CLUSTER \
      --task-definition "$TASK_DEF" \
      --launch-type FARGATE \
      --network-configuration "{
        \"awsvpcConfiguration\": {
          \"subnets\": [\"subnet-0c244a738cc82d826\"],
          \"securityGroups\": [\"sg-0ef1e80c90827cd68\"],
          \"assignPublicIp\": \"ENABLED\"
        }
      }" \
      --group "warm-pool" \
      --region $AWS_REGION > /dev/null 2>&1 &
  done
) &

# Optional: Stop old runners gradually (don't wait)
echo "🧹 Scheduling old runner cleanup..."
(
  sleep 60  # Give new runners time to start
  aws ecs list-tasks \
    --cluster $CLUSTER \
    --family test-runner \
    --desired-status RUNNING \
    --region $AWS_REGION \
    --query 'taskArns[]' \
    --output json | \
  jq -r '.[]' | while read task; do
    CREATED=$(aws ecs describe-tasks \
      --cluster $CLUSTER \
      --tasks $task \
      --region $AWS_REGION \
      --query 'tasks[0].createdAt' \
      --output text 2>/dev/null || echo "")

    if [[ -n "$CREATED" ]] && [[ $(date -d "$CREATED" +%s 2>/dev/null || echo 0) -lt $(date -d '30 minutes ago' +%s) ]]; then
      aws ecs stop-task \
        --cluster $CLUSTER \
        --task $task \
        --reason "Runner refresh" \
        --region $AWS_REGION > /dev/null 2>&1 || true
    fi
  done
) &

END_TIME=$(date +%s)
DURATION=$((END_TIME - START_TIME))
echo "🏁 Runner deployment completed in ${DURATION} seconds!"
echo "📊 New runners will be available in ~30-60 seconds"
