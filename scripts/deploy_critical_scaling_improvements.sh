#!/bin/bash
# Complete deployment script for critical scaling improvements

set -e

echo "🚀 DEPLOYING CRITICAL SCALING IMPROVEMENTS"
echo "=========================================="

# Configuration
REGION="us-west-2"
CLUSTER="keystone-cluster"
ENVIRONMENT="production"
ECR_REPO="157466816238.dkr.ecr.us-west-2.amazonaws.com/keystone"

# Colors
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m'

echo -e "\n${GREEN}Step 1: Check Prerequisites${NC}"
echo "-----------------------------"

# Check AWS CLI
if ! command -v aws &> /dev/null; then
    echo -e "${RED}ERROR: AWS CLI not installed${NC}"
    exit 1
fi

# Check Docker
if ! command -v docker &> /dev/null; then
    echo -e "${RED}ERROR: Docker not installed${NC}"
    exit 1
fi

# Check AWS credentials
if ! aws sts get-caller-identity &> /dev/null; then
    echo -e "${RED}ERROR: AWS credentials not configured${NC}"
    exit 1
fi

echo -e "${GREEN}✓ Prerequisites satisfied${NC}"

echo -e "\n${GREEN}Step 2: Build and Push Updated Backend Image${NC}"
echo "--------------------------------------------"

# Login to ECR
echo "Logging into ECR..."
aws ecr get-login-password --region $REGION | docker login --username AWS --password-stdin $ECR_REPO

# Build backend with new worker configuration
echo "Building backend image with updated worker concurrency..."
cd backend
docker build -t keystone-backend:latest .
docker tag keystone-backend:latest $ECR_REPO/backend:latest
docker push $ECR_REPO/backend:latest

# Build worker image
echo "Building worker image..."
docker build -f Dockerfile.worker -t keystone-worker:latest .
docker tag keystone-worker:latest $ECR_REPO/worker:latest
docker push $ECR_REPO/worker:latest

cd ..

echo -e "${GREEN}✓ Images built and pushed${NC}"

echo -e "\n${GREEN}Step 3: Deploy CloudFormation Stack for Auto-Scaling${NC}"
echo "----------------------------------------------------"

if [ -f "infrastructure/cloudformation/queue-based-autoscaling.yaml" ]; then
    echo "Deploying queue-based auto-scaling..."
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
        --region $REGION \
        --no-fail-on-empty-changeset

    echo -e "${GREEN}✓ Auto-scaling stack deployed${NC}"
else
    echo -e "${YELLOW}WARNING: CloudFormation template not found${NC}"
fi

echo -e "\n${GREEN}Step 4: Update ECS Task Definitions${NC}"
echo "-----------------------------------"

# Create new task definition for API service with environment variables
cat > /tmp/api-task-def.json << EOF
{
    "family": "keystone-api",
    "taskRoleArn": "arn:aws:iam::157466816238:role/ecsTaskRole",
    "executionRoleArn": "arn:aws:iam::157466816238:role/ecsTaskExecutionRole",
    "networkMode": "awsvpc",
    "requiresCompatibilities": ["FARGATE"],
    "cpu": "2048",
    "memory": "4096",
    "containerDefinitions": [
        {
            "name": "api",
            "image": "$ECR_REPO/backend:latest",
            "essential": true,
            "portMappings": [
                {
                    "containerPort": 8000,
                    "protocol": "tcp"
                }
            ],
            "environment": [
                {"name": "ENABLE_METRICS", "value": "true"},
                {"name": "METRICS_PORT", "value": "9091"},
                {"name": "CELERYD_CONCURRENCY", "value": "2"}
            ],
            "logConfiguration": {
                "logDriver": "awslogs",
                "options": {
                    "awslogs-group": "/ecs/keystone-api",
                    "awslogs-region": "$REGION",
                    "awslogs-stream-prefix": "ecs"
                }
            }
        }
    ]
}
EOF

# Register new task definition
echo "Registering new API task definition..."
NEW_API_TASK_DEF=$(aws ecs register-task-definition \
    --cli-input-json file:///tmp/api-task-def.json \
    --region $REGION \
    --query 'taskDefinition.taskDefinitionArn' \
    --output text)

echo "New API task definition: $NEW_API_TASK_DEF"

# Create worker task definition
cat > /tmp/worker-task-def.json << EOF
{
    "family": "keystone-worker",
    "taskRoleArn": "arn:aws:iam::157466816238:role/ecsTaskRole",
    "executionRoleArn": "arn:aws:iam::157466816238:role/ecsTaskExecutionRole",
    "networkMode": "awsvpc",
    "requiresCompatibilities": ["FARGATE"],
    "cpu": "1024",
    "memory": "2048",
    "containerDefinitions": [
        {
            "name": "worker",
            "image": "$ECR_REPO/worker:latest",
            "essential": true,
            "command": ["celery", "-A", "backend.app.tasks", "worker", "-l", "info", "-Q", "runs,suites,default,maintenance", "--concurrency=2"],
            "environment": [
                {"name": "CELERYD_CONCURRENCY", "value": "2"},
                {"name": "ENABLE_METRICS", "value": "true"}
            ],
            "logConfiguration": {
                "logDriver": "awslogs",
                "options": {
                    "awslogs-group": "/ecs/keystone-worker",
                    "awslogs-region": "$REGION",
                    "awslogs-stream-prefix": "ecs"
                }
            }
        }
    ]
}
EOF

# Register worker task definition
echo "Registering new worker task definition..."
NEW_WORKER_TASK_DEF=$(aws ecs register-task-definition \
    --cli-input-json file:///tmp/worker-task-def.json \
    --region $REGION \
    --query 'taskDefinition.taskDefinitionArn' \
    --output text)

echo "New worker task definition: $NEW_WORKER_TASK_DEF"

# Create AI worker task definition
cat > /tmp/ai-worker-task-def.json << EOF
{
    "family": "keystone-ai-worker",
    "taskRoleArn": "arn:aws:iam::157466816238:role/ecsTaskRole",
    "executionRoleArn": "arn:aws:iam::157466816238:role/ecsTaskExecutionRole",
    "networkMode": "awsvpc",
    "requiresCompatibilities": ["FARGATE"],
    "cpu": "2048",
    "memory": "4096",
    "containerDefinitions": [
        {
            "name": "ai-worker",
            "image": "$ECR_REPO/worker:latest",
            "essential": true,
            "command": ["celery", "-A", "backend.app.tasks", "worker", "-l", "info", "-Q", "ai", "--concurrency=1"],
            "environment": [
                {"name": "CELERYD_CONCURRENCY", "value": "1"},
                {"name": "ENABLE_METRICS", "value": "true"}
            ],
            "logConfiguration": {
                "logDriver": "awslogs",
                "options": {
                    "awslogs-group": "/ecs/keystone-ai-worker",
                    "awslogs-region": "$REGION",
                    "awslogs-stream-prefix": "ecs"
                }
            }
        }
    ]
}
EOF

# Register AI worker task definition
echo "Registering new AI worker task definition..."
NEW_AI_WORKER_TASK_DEF=$(aws ecs register-task-definition \
    --cli-input-json file:///tmp/ai-worker-task-def.json \
    --region $REGION \
    --query 'taskDefinition.taskDefinitionArn' \
    --output text)

echo "New AI worker task definition: $NEW_AI_WORKER_TASK_DEF"

echo -e "${GREEN}✓ Task definitions registered${NC}"

echo -e "\n${GREEN}Step 5: Update ECS Services${NC}"
echo "----------------------------"

# Update API service
echo "Updating API service..."
aws ecs update-service \
    --cluster $CLUSTER \
    --service api-svc \
    --task-definition $NEW_API_TASK_DEF \
    --force-new-deployment \
    --region $REGION

# Create or update worker service
echo "Creating/updating worker service..."
aws ecs create-service \
    --cluster $CLUSTER \
    --service-name worker-svc \
    --task-definition $NEW_WORKER_TASK_DEF \
    --desired-count 2 \
    --launch-type FARGATE \
    --network-configuration "awsvpcConfiguration={subnets=[subnet-xxx,subnet-yyy],securityGroups=[sg-xxx],assignPublicIp=DISABLED}" \
    --region $REGION \
    2>/dev/null || \
aws ecs update-service \
    --cluster $CLUSTER \
    --service worker-svc \
    --task-definition $NEW_WORKER_TASK_DEF \
    --desired-count 2 \
    --force-new-deployment \
    --region $REGION

# Create AI worker service
echo "Creating AI worker service..."
aws ecs create-service \
    --cluster $CLUSTER \
    --service-name ai-worker-svc \
    --task-definition $NEW_AI_WORKER_TASK_DEF \
    --desired-count 1 \
    --launch-type FARGATE \
    --network-configuration "awsvpcConfiguration={subnets=[subnet-xxx,subnet-yyy],securityGroups=[sg-xxx],assignPublicIp=DISABLED}" \
    --region $REGION \
    2>/dev/null || \
aws ecs update-service \
    --cluster $CLUSTER \
    --service ai-worker-svc \
    --task-definition $NEW_AI_WORKER_TASK_DEF \
    --desired-count 1 \
    --force-new-deployment \
    --region $REGION

echo -e "${GREEN}✓ Services updated${NC}"

echo -e "\n${GREEN}Step 6: Monitor Deployment${NC}"
echo "-------------------------"

echo "Waiting for services to stabilize..."
aws ecs wait services-stable \
    --cluster $CLUSTER \
    --services api-svc \
    --region $REGION

echo -e "${GREEN}✓ Services are stable${NC}"

echo -e "\n${GREEN}Step 7: Verify Metrics Collection${NC}"
echo "---------------------------------"

sleep 120  # Wait 2 minutes for metrics to start flowing

echo "Checking CloudWatch metrics..."
METRICS_COUNT=$(aws cloudwatch list-metrics \
    --namespace "Keystone/Celery" \
    --metric-name "QueueDepthPerWorker" \
    --region $REGION \
    --query 'Metrics | length(@)' \
    --output text)

if [ "$METRICS_COUNT" -gt 0 ]; then
    echo -e "${GREEN}✓ Metrics are being collected (found $METRICS_COUNT metrics)${NC}"
else
    echo -e "${YELLOW}⚠️  No metrics found yet - may take a few more minutes${NC}"
fi

echo -e "\n${GREEN}Step 8: Test Auto-Scaling${NC}"
echo "------------------------"

echo "Current scaling configuration:"
aws application-autoscaling describe-scalable-targets \
    --service-namespace ecs \
    --resource-ids "service/$CLUSTER/api-svc" \
    --region $REGION \
    --output table

echo -e "\n${GREEN}================================================================${NC}"
echo -e "${GREEN}🎉 CRITICAL SCALING IMPROVEMENTS DEPLOYED SUCCESSFULLY! 🎉${NC}"
echo -e "${GREEN}================================================================${NC}"

echo -e "\n${YELLOW}Next Steps:${NC}"
echo "1. Monitor auto-scaling behavior using:"
echo "   watch 'aws ecs describe-services --cluster $CLUSTER --services api-svc --region $REGION --query \"services[0].{desired:desiredCount,running:runningCount}\"'"
echo ""
echo "2. View CloudWatch alarms at:"
echo "   https://console.aws.amazon.com/cloudwatch/home?region=$REGION#alarmsV2:"
echo ""
echo "3. Check queue depths with:"
echo "   aws cloudwatch get-metric-statistics --namespace Keystone/Celery --metric-name QueueDepthPerWorker --dimensions Name=QueueName,Value=runs --start-time $(date -u -d '1 hour ago' +%Y-%m-%dT%H:%M:%S) --end-time $(date -u +%Y-%m-%dT%H:%M:%S) --period 300 --statistics Average --region $REGION"
echo ""
echo "4. Request AWS quota increases if needed:"
echo "   ./scripts/check_aws_quotas.sh"

# Clean up temp files
rm -f /tmp/api-task-def.json /tmp/worker-task-def.json /tmp/ai-worker-task-def.json
