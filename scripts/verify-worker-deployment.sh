#!/bin/bash
# Verify ECS worker deployment status and health

set -e

echo "🔍 ECS Worker Deployment Verification"
echo "===================================="

AWS_REGION="us-west-1"
CLUSTER="keystone-cluster"

# Check service status
echo -e "\n📊 Service Status:"
for service in celery-runs-worker celery-suite-runs-worker; do
  echo -e "\n--- $service ---"

  # Get service details
  SERVICE_INFO=$(aws ecs describe-services \
    --cluster $CLUSTER \
    --services $service \
    --region $AWS_REGION \
    --query 'services[0].{
      Status: status,
      DesiredCount: desiredCount,
      RunningCount: runningCount,
      PendingCount: pendingCount,
      TaskDefinition: taskDefinition,
      Deployments: deployments[*].{Status: status, TaskDef: taskDefinition, DesiredCount: desiredCount, RunningCount: runningCount, RolloutState: rolloutState}
    }' \
    --output json 2>/dev/null || echo '{"Error": "Service not found"}')

  echo "$SERVICE_INFO" | jq .
done

# Check recent task failures
echo -e "\n❌ Recent Task Failures:"
for service in celery-runs-worker celery-suite-runs-worker; do
  echo -e "\n--- $service failures ---"

  # Get stopped tasks
  STOPPED_TASKS=$(aws ecs list-tasks \
    --cluster $CLUSTER \
    --service-name $service \
    --desired-status STOPPED \
    --region $AWS_REGION \
    --query 'taskArns[0:3]' \
    --output json 2>/dev/null || echo '[]')

  if [ "$STOPPED_TASKS" != "[]" ]; then
    aws ecs describe-tasks \
      --cluster $CLUSTER \
      --tasks $(echo $STOPPED_TASKS | jq -r '.[]') \
      --region $AWS_REGION \
      --query 'tasks[*].{
        TaskArn: taskArn,
        StopCode: stopCode,
        StoppedReason: stoppedReason,
        StoppedAt: stoppedAt,
        Containers: containers[0].{Name: name, ExitCode: exitCode, Reason: reason}
      }' \
      --output table 2>/dev/null || echo "No task details available"
  else
    echo "No recent failures"
  fi
done

# Check if logs are being generated
echo -e "\n📝 Recent Logs (last 5 minutes):"
echo "Checking for worker startup logs..."
aws logs tail /ecs/celery-workers \
  --region $AWS_REGION \
  --since 5m \
  --filter-pattern '"Starting Celery" OR "ERROR" OR "CRITICAL" OR "worker: ready" OR "ModuleNotFoundError"' \
  2>/dev/null | head -20 || echo "No recent logs found"

# Get current task definition details
echo -e "\n📋 Current Task Definition Commands:"
for family in celery-runs-worker celery-suite-runs-worker; do
  echo -e "\n--- $family ---"

  LATEST_TASK_DEF=$(aws ecs list-task-definitions \
    --family-prefix $family \
    --region $AWS_REGION \
    --query 'taskDefinitionArns[0]' \
    --output text 2>/dev/null)

  if [ "$LATEST_TASK_DEF" != "None" ] && [ -n "$LATEST_TASK_DEF" ]; then
    aws ecs describe-task-definition \
      --task-definition $LATEST_TASK_DEF \
      --region $AWS_REGION \
      --query 'taskDefinition.containerDefinitions[0].{
        Command: command,
        Image: image,
        HealthCheck: healthCheck.command
      }' \
      --output json | jq .
  else
    echo "No task definition found"
  fi
done

# Summary
echo -e "\n📊 Summary:"
echo "1. Check if services show ACTIVE status and have running tasks"
echo "2. Look for ModuleNotFoundError in logs - indicates old module path"
echo "3. Verify command shows 'backend.app.tasks' not 'backend.app.workers.worker'"
echo "4. Check for 'worker: ready' in logs - indicates successful startup"
echo ""
echo "If workers are still failing, run: ./scripts/fix-worker-module-path.sh"
