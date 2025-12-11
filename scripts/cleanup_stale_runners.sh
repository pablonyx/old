#!/bin/bash

# Script to clean up stale ECS runners and show vCPU usage

echo "=========================================="
echo "ECS Runner Cleanup and Status Report"
echo "=========================================="

CLUSTER="keystone-cluster"
REGION="us-west-1"

# Get all running tasks
echo -e "\n📊 Fetching all running ECS tasks..."
TASKS=$(aws ecs list-tasks --cluster $CLUSTER --region $REGION --output json | jq -r '.taskArns[]')

if [ -z "$TASKS" ]; then
    echo "No running tasks found."
    exit 0
fi

# Count tasks
TASK_COUNT=$(echo "$TASKS" | wc -l)
echo "Found $TASK_COUNT running tasks"

# Get detailed task information
echo -e "\n🔍 Analyzing task health..."
STALE_TASKS=()
HEALTHY_TASKS=()

for TASK_ARN in $TASKS; do
    # Get task details
    TASK_INFO=$(aws ecs describe-tasks --cluster $CLUSTER --region $REGION --tasks "$TASK_ARN" --output json 2>/dev/null)

    if [ $? -eq 0 ]; then
        # Extract session ID and start time
        SESSION_ID=$(echo "$TASK_INFO" | jq -r '.tasks[0].overrides.containerOverrides[0].environment[] | select(.name=="SESSION_ID") | .value' 2>/dev/null || echo "unknown")
        STARTED_AT=$(echo "$TASK_INFO" | jq -r '.tasks[0].startedAt' 2>/dev/null || echo "unknown")
        TASK_STATUS=$(echo "$TASK_INFO" | jq -r '.tasks[0].lastStatus' 2>/dev/null || echo "unknown")
        DESIRED_STATUS=$(echo "$TASK_INFO" | jq -r '.tasks[0].desiredStatus' 2>/dev/null || echo "unknown")

        # Calculate age in minutes
        if [ "$STARTED_AT" != "unknown" ] && [ "$STARTED_AT" != "null" ]; then
            START_EPOCH=$(date -d "$STARTED_AT" +%s 2>/dev/null || date -j -f "%Y-%m-%dT%H:%M:%S" "$STARTED_AT" +%s 2>/dev/null || echo 0)
            CURRENT_EPOCH=$(date +%s)
            AGE_MINUTES=$(( (CURRENT_EPOCH - START_EPOCH) / 60 ))
        else
            AGE_MINUTES=999
        fi

        # Short task ID for display
        SHORT_TASK=$(echo "$TASK_ARN" | awk -F'/' '{print $NF}' | cut -c1-12)

        echo -n "Task $SHORT_TASK (Session: $SESSION_ID): "

        # Check task health
        if [ "$TASK_STATUS" != "RUNNING" ] || [ "$DESIRED_STATUS" != "RUNNING" ]; then
            echo "❌ Not running (Status: $TASK_STATUS, Desired: $DESIRED_STATUS)"
            STALE_TASKS+=("$TASK_ARN")
        elif [ $AGE_MINUTES -gt 30 ]; then
            echo "⚠️  Old task (${AGE_MINUTES} minutes old)"
            STALE_TASKS+=("$TASK_ARN")
        elif [[ "$SESSION_ID" == warm-* ]] && [ $AGE_MINUTES -gt 5 ]; then
            # Warm pool runners older than 5 minutes without being claimed
            echo "🔄 Stale warm pool runner (${AGE_MINUTES} minutes old)"
            STALE_TASKS+=("$TASK_ARN")
        else
            echo "✅ Healthy (${AGE_MINUTES} minutes old)"
            HEALTHY_TASKS+=("$TASK_ARN")
        fi
    fi
done

# Summary
echo -e "\n📈 Summary:"
echo "- Total tasks: $TASK_COUNT"
echo "- Healthy tasks: ${#HEALTHY_TASKS[@]}"
echo "- Stale tasks to clean: ${#STALE_TASKS[@]}"

# vCPU calculation (2 vCPUs per task)
VCPU_IN_USE=$((TASK_COUNT * 2))
VCPU_TO_FREE=$((${#STALE_TASKS[@]} * 2))
echo -e "\n💻 vCPU Usage:"
echo "- Currently in use: $VCPU_IN_USE vCPUs"
echo "- Will be freed: $VCPU_TO_FREE vCPUs"
echo "- After cleanup: $((VCPU_IN_USE - VCPU_TO_FREE)) vCPUs"

# Stop stale tasks
if [ ${#STALE_TASKS[@]} -gt 0 ]; then
    echo -e "\n🧹 Cleaning up ${#STALE_TASKS[@]} stale tasks..."

    for TASK_ARN in "${STALE_TASKS[@]}"; do
        SHORT_TASK=$(echo "$TASK_ARN" | awk -F'/' '{print $NF}' | cut -c1-12)
        echo -n "Stopping $SHORT_TASK... "

        aws ecs stop-task --cluster $CLUSTER --region $REGION --task "$TASK_ARN" > /dev/null 2>&1

        if [ $? -eq 0 ]; then
            echo "✅ Stopped"
        else
            echo "❌ Failed"
        fi
    done

    echo -e "\n✨ Cleanup complete!"
else
    echo -e "\n✅ No stale tasks to clean up!"
fi

# Check warm pool status
echo -e "\n🏊 Checking warm pool status..."
ssh ec2-user@api.withkeystone.com "docker exec keystone-api python3 -c \"
import redis
import json
r = redis.Redis(host='keystone-redis.vpo9py.0001.usw1.cache.amazonaws.com', port=6379, decode_responses=True)
idle = r.lrange('warm_pool:idle', 0, -1)
in_use = list(r.smembers('warm_pool:in_use'))
print(f'Warm Pool Status:')
print(f'- Idle runners: {len(idle)}')
print(f'- In-use runners: {len(in_use)}')
print(f'- Total: {len(idle) + len(in_use)}')
\""

echo -e "\n=========================================="
echo "✅ Cleanup script completed!"
echo "=========================================="
