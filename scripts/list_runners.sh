#!/bin/bash

# List all test runners and their task definitions
# Usage: ./scripts/list_runners.sh

CLUSTER="keystone-cluster"
REGION="us-west-1"
REDIS_HOST="keystone-redis.vpo9py.0001.usw1.cache.amazonaws.com"

echo "🔍 Fetching runner information..."
echo "================================"

# Get all running tasks for test-runner family
TASKS=$(aws ecs list-tasks \
  --cluster $CLUSTER \
  --family test-runner \
  --desired-status RUNNING \
  --region $REGION \
  --query 'taskArns[]' \
  --output json)

if [ "$TASKS" = "[]" ]; then
  echo "📭 No runners currently running"
  exit 0
fi

# Get detailed task information
TASK_DETAILS=$(aws ecs describe-tasks \
  --cluster $CLUSTER \
  --tasks $(echo $TASKS | jq -r '.[]') \
  --region $REGION \
  --output json)

# Print header
printf "%-15s %-20s %-20s %-10s %-25s\n" \
  "TASK_ID" "TASK_DEFINITION" "STATUS" "STARTED" "SESSION_ID"
echo "--------------------------------------------------------------------------------"

# Parse and display each task
echo $TASK_DETAILS | jq -r '.tasks[] |
  [
    (.taskArn | split("/") | .[-1] | split(":")[0][0:12]),
    (.taskDefinitionArn | split("/") | .[-1]),
    .lastStatus,
    (.startedAt // "N/A"),
    (try (.overrides.containerOverrides[0].environment[] | select(.name == "SESSION_ID").value) catch "N/A")
  ] | @tsv' | while IFS=$'\t' read -r task_id task_def status started session_id; do

    # Format start time
    if [ "$started" != "N/A" ]; then
      started=$(date -d "$started" "+%Y-%m-%d %H:%M:%S" 2>/dev/null || echo "$started")
    fi

    # Highlight different task definitions
    if [[ "$task_def" == *":18" ]]; then
      color="\033[0;32m"  # Green for latest
    else
      color="\033[0;33m"  # Yellow for older
    fi

    printf "${color}%-15s %-20s %-20s %-10s %-25s\033[0m\n" \
      "$task_id" "$task_def" "$status" "$started" "$session_id"
done

echo ""
echo "📊 Summary:"
echo "-----------"

# Count by task definition
echo $TASK_DETAILS | jq -r '.tasks[].taskDefinitionArn | split("/") | .[-1]' | sort | uniq -c | while read count task_def; do
  echo "  $task_def: $count runners"
done

# Show warm pool status
echo ""
echo "🏊 Warm Pool Status:"
echo "-------------------"

# Check Redis for pool status
if command -v redis-cli &> /dev/null; then
  IDLE_COUNT=$(redis-cli -h $REDIS_HOST llen warm_pool:idle 2>/dev/null || echo "?")
  IN_USE_COUNT=$(redis-cli -h $REDIS_HOST scard warm_pool:in_use 2>/dev/null || echo "?")
  ACTIVE_TASK_DEF=$(redis-cli -h $REDIS_HOST get runner:active_task_def 2>/dev/null || echo "unknown")

  echo "  Idle runners: $IDLE_COUNT"
  echo "  In-use runners: $IN_USE_COUNT"
  echo "  Active task def: $ACTIVE_TASK_DEF"
else
  echo "  (Install redis-cli for pool status)"
fi

# Show deployment status
DEPLOY_FLAG=$(aws ssm get-parameter \
  --name "/keystone/warm_pool/deploying" \
  --region $REGION \
  --query 'Parameter.Value' \
  --output text 2>/dev/null || echo "false")

if [ "$DEPLOY_FLAG" = "true" ]; then
  echo ""
  echo "⚠️  DEPLOYMENT IN PROGRESS - Pool is draining"
fi

echo ""
echo "💡 Tips:"
echo "  - Green = Latest task definition"
echo "  - Yellow = Older task definition (may be draining)"
echo "  - Use 'aws logs tail /ecs/test-runner --follow' to watch logs"
