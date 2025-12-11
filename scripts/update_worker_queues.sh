#!/bin/bash
# Update ECS workers to listen to both queue name variants (underscore and hyphen)

set -e

echo "🔄 Updating worker task definitions to handle queue name variants..."

# Update runs worker
echo "Updating celery-runs-worker..."
RUNS_TASK_DEF=$(aws ecs describe-services \
  --cluster keystone-cluster \
  --services celery-runs-worker \
  --region us-west-1 \
  --query 'services[0].taskDefinition' \
  --output text)

RUNS_TASK_JSON=$(aws ecs describe-task-definition \
  --task-definition $RUNS_TASK_DEF \
  --region us-west-1 \
  --query 'taskDefinition')

# Update the command to listen to both 'runs' queues (though this one doesn't have the issue)
echo "$RUNS_TASK_JSON" | jq '.containerDefinitions[0].command = ["sh", "-c", "celery -A backend.app.workers.worker worker -Q runs,maintenance -l info -c 2"]' > /tmp/runs-task-def.json

# Update suite runs worker to listen to both variants
echo "Updating celery-suite-runs-worker..."
SUITE_TASK_DEF=$(aws ecs describe-services \
  --cluster keystone-cluster \
  --services celery-suite-runs-worker \
  --region us-west-1 \
  --query 'services[0].taskDefinition' \
  --output text)

SUITE_TASK_JSON=$(aws ecs describe-task-definition \
  --task-definition $SUITE_TASK_DEF \
  --region us-west-1 \
  --query 'taskDefinition')

# Update the command to listen to BOTH 'suite_runs' and 'suite-runs'
echo "$SUITE_TASK_JSON" | jq '.containerDefinitions[0].command = ["sh", "-c", "celery -A backend.app.workers.worker worker -Q suite_runs,suite-runs,maintenance -l info -c 2"]' > /tmp/suite-task-def.json

# Register new task definitions
echo "Registering updated task definitions..."
NEW_RUNS_TASK=$(aws ecs register-task-definition \
  --cli-input-json file:///tmp/runs-task-def.json \
  --region us-west-1 \
  --query 'taskDefinition.taskDefinitionArn' \
  --output text)

NEW_SUITE_TASK=$(aws ecs register-task-definition \
  --cli-input-json file:///tmp/suite-task-def.json \
  --region us-west-1 \
  --query 'taskDefinition.taskDefinitionArn' \
  --output text)

# Update services to use new task definitions
echo "Updating ECS services..."
aws ecs update-service \
  --cluster keystone-cluster \
  --service celery-runs-worker \
  --task-definition $NEW_RUNS_TASK \
  --force-new-deployment \
  --region us-west-1

aws ecs update-service \
  --cluster keystone-cluster \
  --service celery-suite-runs-worker \
  --task-definition $NEW_SUITE_TASK \
  --force-new-deployment \
  --region us-west-1

echo "✅ Workers updated to handle both queue name variants"
echo "⏳ Deployments in progress. Check status with: make ci-status"
