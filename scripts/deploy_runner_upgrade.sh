#!/bin/bash
# Runner upgrade script - Zero downtime deployment

set -e

# Configuration
CLUSTER="your-cluster-name"
REGION="us-west-2"
ECR_REPO="your-ecr-repo"
API_ENDPOINT="https://api.withkeystone.com"

echo "🚀 Starting runner upgrade process..."

# Step 1: Build and push new runner image
echo "📦 Building new runner image..."
cd runner
docker build -t runner:latest .
docker tag runner:latest $ECR_REPO:latest
docker push $ECR_REPO:latest

# Step 2: Register new task definition
echo "📝 Registering new task definition..."
NEW_TASK_DEF=$(aws ecs register-task-definition \
    --family runner \
    --requires-compatibilities FARGATE \
    --network-mode awsvpc \
    --cpu 2048 \
    --memory 4096 \
    --container-definitions "[{
        \"name\": \"runner\",
        \"image\": \"$ECR_REPO:latest\",
        \"essential\": true,
        \"portMappings\": [{\"containerPort\": 9222}]
    }]" \
    --query 'taskDefinition.taskDefinitionArn' \
    --output text)

echo "✅ New task definition: $NEW_TASK_DEF"

# Step 3: Update active task definition via API
echo "🔄 Updating active task definition..."
curl -X POST "$API_ENDPOINT/api/v1/worker/update-task-definition" \
    -H "Authorization: Bearer $AUTH_TOKEN" \
    -H "Content-Type: application/json" \
    -d "{\"task_def_arn\": \"$NEW_TASK_DEF\"}"

echo "✅ Task definition updated. Warm pool will refresh with new runners."

# Step 4: Monitor the transition
echo "📊 Monitoring warm pool status..."
for i in {1..10}; do
    sleep 10
    curl -s "$API_ENDPOINT/api/v1/worker/pool" \
        -H "Authorization: Bearer $AUTH_TOKEN" | jq .
done

echo "🎉 Runner upgrade complete with zero downtime!"
