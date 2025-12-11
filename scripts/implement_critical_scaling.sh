#!/bin/bash
# Script to implement critical scaling improvements

set -e

echo "🚀 Implementing Critical Scaling Improvements for Keystone Platform"
echo "================================================================="

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

# Configuration
REGION="us-west-2"
CLUSTER="keystone-cluster"
ENVIRONMENT="production"

echo -e "\n${GREEN}Step 1: Deploy Queue-Based Auto-Scaling${NC}"
echo "----------------------------------------"

# Deploy CloudFormation stack
echo "Deploying CloudFormation stack for queue-based auto-scaling..."
aws cloudformation deploy \
    --template-file infrastructure/cloudformation/queue-based-autoscaling.yaml \
    --stack-name keystone-queue-autoscaling \
    --parameter-overrides \
        Environment=$ENVIRONMENT \
        ClusterName=$CLUSTER \
        ApiServiceName=api-svc \
        MinTasks=2 \
        MaxTasks=10 \
        QueueDepthThreshold=3 \
    --capabilities CAPABILITY_IAM \
    --region $REGION

echo -e "${GREEN}✓ Queue-based auto-scaling deployed${NC}"

echo -e "\n${GREEN}Step 2: Reduce Worker Concurrency${NC}"
echo "--------------------------------"

# Show current Celery configuration
echo "Current Celery worker configuration:"
grep -n "worker_concurrency\|CELERYD_CONCURRENCY" backend/app/core/celery_app.py || echo "Not found in celery_app.py"
grep -n "concurrency" backend/Dockerfile || echo "Not found in Dockerfile"

echo -e "\n${YELLOW}ACTION REQUIRED:${NC} Update the following files:"
echo "1. backend/app/core/celery_app.py - Set worker_concurrency = 2"
echo "2. backend/Dockerfile - Update CMD to use --concurrency=2"
echo "3. Or set CELERYD_CONCURRENCY=2 in environment variables"

echo -e "\n${GREEN}Step 3: Increase DESIRED_IDLE Runner Pool${NC}"
echo "-----------------------------------------"

# Show current DESIRED_IDLE setting
echo "Current DESIRED_IDLE setting:"
grep -n "DESIRED_IDLE" backend/app/features/worker/service.py

echo -e "\n${YELLOW}ACTION REQUIRED:${NC} Update DESIRED_IDLE from 3 to 15 in:"
echo "backend/app/features/worker/service.py"

echo -e "\n${GREEN}Step 4: Create Separate AI Task Queue${NC}"
echo "-------------------------------------"

# Check current queue configuration
echo "Current Celery queue configuration:"
grep -n "task_routes\|Queue" backend/app/core/celery_app.py || echo "Queue routing not configured"

echo -e "\n${YELLOW}ACTION REQUIRED:${NC} Update Celery configuration to:"
echo "1. Create a new 'ai' queue"
echo "2. Route AI tasks to the 'ai' queue"
echo "3. Deploy separate workers for the 'ai' queue"

echo -e "\n${GREEN}Step 5: Verify Metrics Collection${NC}"
echo "---------------------------------"

# Check if metrics are being collected
echo "Checking CloudWatch metrics..."
aws cloudwatch list-metrics \
    --namespace "Keystone/Celery" \
    --metric-name "QueueDepthPerWorker" \
    --region $REGION | jq '.Metrics | length'

echo -e "\n${GREEN}Step 6: Monitor Auto-Scaling${NC}"
echo "----------------------------"

# Show current ECS service status
echo "Current ECS service status:"
aws ecs describe-services \
    --cluster $CLUSTER \
    --services api-svc \
    --region $REGION \
    --query 'services[0].{desired:desiredCount,running:runningCount,pending:pendingCount}' \
    --output json

echo -e "\n${GREEN}Monitoring Commands:${NC}"
echo "# Watch auto-scaling in action:"
echo "watch -n 10 'aws ecs describe-services --cluster $CLUSTER --services api-svc --region $REGION --query \"services[0].{desired:desiredCount,running:runningCount}\" --output json'"

echo "# View CloudWatch alarms:"
echo "aws cloudwatch describe-alarms --alarm-names \"$ENVIRONMENT-runs-queue-depth-high\" \"$ENVIRONMENT-ai-queue-depth-high\" --region $REGION"

echo "# View scaling activities:"
echo "aws application-autoscaling describe-scaling-activities --service-namespace ecs --resource-id \"service/$CLUSTER/api-svc\" --region $REGION"

echo -e "\n${GREEN}=================================================================${NC}"
echo -e "${GREEN}Critical scaling improvements have been deployed!${NC}"
echo -e "${YELLOW}Please complete the ACTION REQUIRED items above.${NC}"
echo -e "================================================================="
