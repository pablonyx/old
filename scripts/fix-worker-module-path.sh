#!/bin/bash
# Fix ECS worker deployment by updating module paths

set -e

echo "🔧 Fixing ECS Worker Deployment - Module Path Update"
echo "=================================================="

# Set AWS region
AWS_REGION="us-west-1"
CLUSTER="keystone-cluster"

# 1. Stop the failing services first
echo "1️⃣ Stopping services to break the failure loop..."
for service in celery-runs-worker celery-suite-runs-worker; do
  echo "   Stopping $service..."
  aws ecs update-service \
    --cluster $CLUSTER \
    --service $service \
    --desired-count 0 \
    --region $AWS_REGION \
    --no-cli-pager
done

echo "⏳ Waiting for services to stop (30s)..."
sleep 30

# 2. Create updated task definitions with correct module path
echo "2️⃣ Creating updated task definitions..."

for queue in runs suite_runs; do
  FAMILY="celery-${queue//_/-}-worker"

  echo "   Creating task definition for $FAMILY..."

  cat > /tmp/${FAMILY}-fixed.json << EOF
{
  "family": "${FAMILY}",
  "taskRoleArn": "arn:aws:iam::157466816238:role/ecsTaskExecutionRole",
  "executionRoleArn": "arn:aws:iam::157466816238:role/ecsTaskExecutionRole",
  "networkMode": "awsvpc",
  "requiresCompatibilities": ["FARGATE"],
  "cpu": "2048",
  "memory": "4096",
  "containerDefinitions": [{
    "name": "celery-worker",
    "image": "157466816238.dkr.ecr.us-west-1.amazonaws.com/celery-worker:latest",
    "essential": true,
    "command": [
      "celery", "-A", "backend.app.tasks",
      "worker", "-Q", "${queue}", "-l", "info",
      "-c", "2", "--max-tasks-per-child", "25"
    ],
    "environment": [
      {"name": "S3_BUCKET", "value": "keystone-runs-dev"},
      {"name": "PYTHONPATH", "value": "/app"},
      {"name": "AWS_REGION", "value": "us-west-1"},
      {"name": "AWS_DEFAULT_REGION", "value": "us-west-1"},
      {"name": "ENV", "value": "production"},
      {"name": "CONTAINER_MODE", "value": "ecs"},
      {"name": "LOCAL_DEV", "value": "false"},
      {"name": "CLUSTER", "value": "keystone-cluster"},
      {"name": "RUNNER_IMAGE", "value": "157466816238.dkr.ecr.us-west-1.amazonaws.com/runner:latest"},
      {"name": "FARGATE_SUBNET", "value": "subnet-0c244a738cc82d826"},
      {"name": "FARGATE_SG", "value": "sg-0ef1e80c90827cd68"},
      {"name": "BACKEND_URL", "value": "https://api.withkeystone.com"},
      {"name": "APP_URL", "value": "https://app.withkeystone.com"},
      {"name": "FRONTEND_ORIGIN", "value": "https://app.withkeystone.com"}
    ],
    "secrets": [
      {"name": "DATABASE_URL", "valueFrom": "arn:aws:secretsmanager:us-west-1:157466816238:secret:prod/keystone/database-url"},
      {"name": "REDIS_URL", "valueFrom": "arn:aws:secretsmanager:us-west-1:157466816238:secret:prod/keystone/redis-url"},
      {"name": "CELERY_BROKER_URL", "valueFrom": "arn:aws:secretsmanager:us-west-1:157466816238:secret:prod/keystone/redis-url"},
      {"name": "CELERY_RESULT_BACKEND", "valueFrom": "arn:aws:secretsmanager:us-west-1:157466816238:secret:prod/keystone/redis-url"},
      {"name": "OPENAI_API_KEY", "valueFrom": "arn:aws:secretsmanager:us-west-1:157466816238:secret:prod/keystone/openai-api-key"},
      {"name": "ANTHROPIC_API_KEY", "valueFrom": "arn:aws:secretsmanager:us-west-1:157466816238:secret:prod/keystone/anthropic-api-key"}
    ],
    "logConfiguration": {
      "logDriver": "awslogs",
      "options": {
        "awslogs-group": "/ecs/celery-workers",
        "awslogs-region": "us-west-1",
        "awslogs-stream-prefix": "${queue}",
        "awslogs-create-group": "true"
      }
    },
    "healthCheck": {
      "command": ["CMD-SHELL", "celery -A backend.app.tasks inspect ping -d celery@\$HOSTNAME || exit 1"],
      "interval": 30,
      "timeout": 20,
      "retries": 5,
      "startPeriod": 120
    }
  }]
}
EOF

  # Register the new task definition
  TASK_DEF_ARN=$(aws ecs register-task-definition \
    --cli-input-json file:///tmp/${FAMILY}-fixed.json \
    --region $AWS_REGION \
    --query 'taskDefinition.taskDefinitionArn' \
    --output text)

  echo "   ✅ Registered: $TASK_DEF_ARN"
done

# 3. Update services with new task definitions
echo "3️⃣ Updating services with fixed task definitions..."

for service in celery-runs-worker celery-suite-runs-worker; do
  echo "   Updating $service..."

  aws ecs update-service \
    --cluster $CLUSTER \
    --service $service \
    --task-definition $service \
    --desired-count 1 \
    --force-new-deployment \
    --region $AWS_REGION \
    --no-cli-pager
done

# 4. Monitor deployment
echo "4️⃣ Monitoring deployment status..."
echo ""
echo "Check deployment progress with:"
echo "  aws ecs describe-services --cluster $CLUSTER --services celery-runs-worker celery-suite-runs-worker --region $AWS_REGION"
echo ""
echo "View logs with:"
echo "  aws logs tail /ecs/celery-workers --region $AWS_REGION --follow"
echo ""
echo "✅ Fix applied! The workers should start deploying with the correct module path."
echo ""
echo "⚠️  IMPORTANT: Update the GitHub Actions workflow to use 'backend.app.tasks' instead of 'backend.app.workers.worker'"
