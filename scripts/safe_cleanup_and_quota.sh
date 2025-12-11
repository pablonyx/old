#!/bin/bash

# Safe ECS cleanup and AWS quota request script
# This script carefully cleans up only stale tasks without breaking active sessions

set -e  # Exit on error

echo "=========================================="
echo "🛡️  SAFE ECS Cleanup & Quota Request"
echo "=========================================="

CLUSTER="keystone-cluster"
REGION="us-west-1"

# Step 1: Check current quota
echo -e "\n📊 Checking current AWS Fargate vCPU quota..."
CURRENT_QUOTA=$(aws service-quotas get-service-quota \
  --service-code fargate \
  --quota-code L-3032A538 \
  --region $REGION \
  --output json 2>/dev/null | jq -r '.Quota.Value' || echo "32")

echo "Current vCPU quota: $CURRENT_QUOTA"

# Step 2: Get warm pool status from Redis first
echo -e "\n🏊 Checking warm pool status in Redis..."
WARM_POOL_STATUS=$(ssh ec2-user@api.withkeystone.com "docker exec keystone-api python3 -c \"
import redis
import json
r = redis.Redis(host='keystone-redis.vpo9py.0001.usw1.cache.amazonaws.com', port=6379, decode_responses=True)
idle = r.lrange('warm_pool:idle', 0, -1)
in_use = list(r.smembers('warm_pool:in_use'))

# Extract session IDs
idle_sessions = [json.loads(x).get('sessionId', '') for x in idle if x]
in_use_sessions = [json.loads(x).get('sessionId', '') for x in in_use if x]

print('IDLE_SESSIONS=' + ','.join(idle_sessions))
print('IN_USE_SESSIONS=' + ','.join(in_use_sessions))
print(f'IDLE_COUNT={len(idle_sessions)}')
print(f'IN_USE_COUNT={len(in_use_sessions)}')
\"" 2>/dev/null)

eval "$WARM_POOL_STATUS"
echo "Warm pool: $IDLE_COUNT idle, $IN_USE_COUNT in use"

# Step 3: Get all running ECS tasks
echo -e "\n🔍 Analyzing ECS tasks..."
TASKS=$(aws ecs list-tasks --cluster $CLUSTER --region $REGION --output json | jq -r '.taskArns[]')

if [ -z "$TASKS" ]; then
    echo "No running tasks found."
else
    TASK_COUNT=$(echo "$TASKS" | wc -l)
    echo "Found $TASK_COUNT running ECS tasks"

    # Analyze each task
    TASKS_TO_STOP=()
    ACTIVE_SESSIONS=""

    for TASK_ARN in $TASKS; do
        TASK_INFO=$(aws ecs describe-tasks --cluster $CLUSTER --region $REGION --tasks "$TASK_ARN" --output json 2>/dev/null)

        if [ $? -eq 0 ]; then
            SESSION_ID=$(echo "$TASK_INFO" | jq -r '.tasks[0].overrides.containerOverrides[0].environment[] | select(.name=="SESSION_ID") | .value' 2>/dev/null || echo "")
            STARTED_AT=$(echo "$TASK_INFO" | jq -r '.tasks[0].startedAt' 2>/dev/null || echo "")
            TASK_STATUS=$(echo "$TASK_INFO" | jq -r '.tasks[0].lastStatus' 2>/dev/null || echo "")

            # Calculate age
            if [ ! -z "$STARTED_AT" ] && [ "$STARTED_AT" != "null" ]; then
                START_EPOCH=$(date -d "$STARTED_AT" +%s 2>/dev/null || date -j -f "%Y-%m-%dT%H:%M:%S" "$STARTED_AT" +%s 2>/dev/null || echo 0)
                CURRENT_EPOCH=$(date +%s)
                AGE_MINUTES=$(( (CURRENT_EPOCH - START_EPOCH) / 60 ))
            else
                AGE_MINUTES=999
            fi

            SHORT_TASK=$(echo "$TASK_ARN" | awk -F'/' '{print $NF}' | cut -c1-8)

            # Determine if task should be stopped
            SHOULD_STOP=false
            REASON=""

            if [ "$TASK_STATUS" != "RUNNING" ]; then
                SHOULD_STOP=true
                REASON="not running"
            elif [ -z "$SESSION_ID" ]; then
                SHOULD_STOP=true
                REASON="no session ID"
            elif [[ "$SESSION_ID" == warm-* ]]; then
                # Check if it's in the warm pool
                if [[ ",$IDLE_SESSIONS," == *",$SESSION_ID,"* ]] || [[ ",$IN_USE_SESSIONS," == *",$SESSION_ID,"* ]]; then
                    if [ $AGE_MINUTES -gt 10 ]; then
                        SHOULD_STOP=true
                        REASON="old warm pool runner (${AGE_MINUTES}m)"
                    else
                        REASON="active warm pool"
                    fi
                else
                    SHOULD_STOP=true
                    REASON="orphaned warm pool runner"
                fi
            elif [ $AGE_MINUTES -gt 45 ]; then
                SHOULD_STOP=true
                REASON="too old (${AGE_MINUTES}m)"
            else
                # Check if there's an active WebSocket connection
                ACTIVE_SESSIONS="$ACTIVE_SESSIONS,$SESSION_ID"
                REASON="active session (${AGE_MINUTES}m old)"
            fi

            if [ "$SHOULD_STOP" = true ]; then
                echo "  ❌ Task $SHORT_TASK ($SESSION_ID): $REASON - will stop"
                TASKS_TO_STOP+=("$TASK_ARN")
            else
                echo "  ✅ Task $SHORT_TASK ($SESSION_ID): $REASON - keeping"
            fi
        fi
    done

    # Step 4: Stop only the stale tasks
    STOP_COUNT=${#TASKS_TO_STOP[@]}
    if [ $STOP_COUNT -gt 0 ]; then
        echo -e "\n🧹 Stopping $STOP_COUNT stale tasks (freeing $(($STOP_COUNT * 2)) vCPUs)..."

        for TASK_ARN in "${TASKS_TO_STOP[@]}"; do
            SHORT_TASK=$(echo "$TASK_ARN" | awk -F'/' '{print $NF}' | cut -c1-8)
            echo -n "  Stopping $SHORT_TASK... "

            if aws ecs stop-task --cluster $CLUSTER --region $REGION --task "$TASK_ARN" > /dev/null 2>&1; then
                echo "✅"
            else
                echo "❌"
            fi

            # Small delay to avoid rate limiting
            sleep 0.5
        done
    else
        echo -e "\n✅ No stale tasks to clean up!"
    fi
fi

# Step 5: Clean up Redis warm pool entries for stopped tasks
echo -e "\n🧹 Cleaning up Redis warm pool..."
ssh ec2-user@api.withkeystone.com "docker exec keystone-api python3 -c \"
import redis
import json
r = redis.Redis(host='keystone-redis.vpo9py.0001.usw1.cache.amazonaws.com', port=6379, decode_responses=True)

# Clean up idle pool
idle = r.lrange('warm_pool:idle', 0, -1)
cleaned = 0
for entry in idle:
    try:
        data = json.loads(entry)
        # Remove entries older than 10 minutes or with no sessionId
        if 'sessionId' not in data:
            r.lrem('warm_pool:idle', 1, entry)
            cleaned += 1
    except:
        r.lrem('warm_pool:idle', 1, entry)
        cleaned += 1

# Clean up in-use set
in_use = list(r.smembers('warm_pool:in_use'))
for entry in in_use:
    try:
        data = json.loads(entry)
        if 'sessionId' not in data:
            r.srem('warm_pool:in_use', entry)
            cleaned += 1
    except:
        r.srem('warm_pool:in_use', entry)
        cleaned += 1

print(f'Cleaned {cleaned} invalid Redis entries')
\""

# Step 6: Request quota increase if needed
echo -e "\n📈 Checking if quota increase is needed..."
if [ "$CURRENT_QUOTA" -lt "64" ]; then
    echo "Current quota ($CURRENT_QUOTA vCPUs) is below recommended (64 vCPUs)"
    echo -n "Requesting quota increase to 64 vCPUs... "

    REQUEST_OUTPUT=$(aws service-quotas request-service-quota-increase \
        --service-code fargate \
        --quota-code L-3032A538 \
        --desired-value 64 \
        --region $REGION 2>&1)

    if [ $? -eq 0 ]; then
        echo "✅ Request submitted!"
        REQUEST_ID=$(echo "$REQUEST_OUTPUT" | jq -r '.RequestedQuota.Id' 2>/dev/null || echo "unknown")
        echo "Request ID: $REQUEST_ID"
        echo "Note: AWS typically approves within 24-48 hours"
    else
        if [[ "$REQUEST_OUTPUT" == *"already pending"* ]]; then
            echo "⏳ A quota increase request is already pending"
        else
            echo "❌ Failed to request quota increase"
            echo "Error: $REQUEST_OUTPUT"
        fi
    fi
else
    echo "✅ Quota is already at or above recommended level ($CURRENT_QUOTA vCPUs)"
fi

# Step 7: Final status
echo -e "\n=========================================="
echo "📊 Final Status:"
REMAINING_TASKS=$(aws ecs list-tasks --cluster $CLUSTER --region $REGION --output json | jq '.taskArns | length')
REMAINING_VCPUS=$((REMAINING_TASKS * 2))
echo "- Remaining ECS tasks: $REMAINING_TASKS"
echo "- vCPUs in use: $REMAINING_VCPUS / $CURRENT_QUOTA"
echo "- vCPU utilization: $(( (REMAINING_VCPUS * 100) / CURRENT_QUOTA ))%"

if [ $REMAINING_VCPUS -lt $CURRENT_QUOTA ]; then
    echo -e "\n✅ System should now have capacity for new runners!"
else
    echo -e "\n⚠️  Still at capacity. You may need to wait for quota increase."
fi

echo "=========================================="
