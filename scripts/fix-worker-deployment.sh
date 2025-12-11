#!/bin/bash
# Emergency fix for stuck worker deployments

set -e

echo "🚨 Emergency Worker Deployment Fix"
echo "================================="

# 1. Stop the failing deployments
echo "1️⃣ Stopping current deployments..."
aws ecs update-service \
  --cluster keystone-cluster \
  --service celery-runs-worker \
  --desired-count 0 \
  --region us-west-1

aws ecs update-service \
  --cluster keystone-cluster \
  --service celery-suite-runs-worker \
  --desired-count 0 \
  --region us-west-1

echo "⏳ Waiting for tasks to stop..."
sleep 30

# 2. Check logs for any available tasks
echo "2️⃣ Checking recent logs..."
aws logs tail /ecs/celery-workers --since 10m --region us-west-1 || echo "No logs found"

# 3. Update task definition with more resources and debugging
echo "3️⃣ Creating new task definition with fixes..."
cat > /tmp/worker-task-def.json << 'EOF'
{
  "family": "celery-runs-worker",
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
      "sh", "-c",
      "echo 'Starting Celery worker...' && celery -A backend.app.workers.worker worker -Q runs,maintenance -l info -c 2 --max-tasks-per-child 25"
    ],
    "environment": [
      {"name": "S3_BUCKET", "value": "keystone-runs-dev"},
      {"name": "PYTHONPATH", "value": "/app"},
      {"name": "AWS_REGION", "value": "us-west-1"},
      {"name": "LOG_LEVEL", "value": "DEBUG"}
    ],
    "secrets": [
      {"name": "DATABASE_URL", "valueFrom": "arn:aws:secretsmanager:us-west-1:157466816238:secret:prod/keystone/database-url"},
      {"name": "REDIS_URL", "valueFrom": "arn:aws:secretsmanager:us-west-1:157466816238:secret:prod/keystone/redis-url"}
    ],
    "logConfiguration": {
      "logDriver": "awslogs",
      "options": {
        "awslogs-group": "/ecs/celery-workers",
        "awslogs-region": "us-west-1",
        "awslogs-stream-prefix": "ecs",
        "awslogs-create-group": "true"
      }
    },
    "healthCheck": {
      "command": ["CMD-SHELL", "celery -A backend.app.workers.worker inspect active || exit 1"],
      "interval": 30,
      "timeout": 10,
      "retries": 3,
      "startPeriod": 60
    }
  }]
}
EOF

# Register new task definition
TASK_DEF_ARN=$(aws ecs register-task-definition \
  --cli-input-json file:///tmp/worker-task-def.json \
  --region us-west-1 \
  --query 'taskDefinition.taskDefinitionArn' \
  --output text)

echo "✅ New task definition: $TASK_DEF_ARN"

# 4. Update services with new task definition
echo "4️⃣ Updating services with new task definition..."
aws ecs update-service \
  --cluster keystone-cluster \
  --service celery-runs-worker \
  --task-definition celery-runs-worker \
  --desired-count 1 \
  --region us-west-1

aws ecs update-service \
  --cluster keystone-cluster \
  --service celery-suite-runs-worker \
  --task-definition celery-suite-runs-worker \
  --desired-count 1 \
  --region us-west-1

echo "5️⃣ Monitoring deployment..."
echo "Check status with:"
echo "  aws ecs describe-services --cluster keystone-cluster --services celery-runs-worker --region us-west-1"
echo "  aws logs tail /ecs/celery-workers --follow --region us-west-1"
