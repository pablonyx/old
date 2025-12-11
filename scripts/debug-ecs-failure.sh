#!/bin/bash
# Debug ECS worker failures

echo "🔍 ECS Worker Failure Diagnosis"
echo "==============================="

# Get recent task failures
echo -e "\n📋 Recent Task Failures:"
aws ecs list-tasks \
  --cluster keystone-cluster \
  --service-name celery-runs-worker \
  --desired-status STOPPED \
  --region us-west-1 \
  --query 'taskArns[0:5]' \
  --output json | jq -r '.[]' | while read task; do
    echo -e "\nTask: $(basename $task)"
    aws ecs describe-tasks \
      --cluster keystone-cluster \
      --tasks $task \
      --region us-west-1 \
      --query 'tasks[0].{stopCode: stopCode, stoppedReason: stoppedReason}' \
      --output table
done

# Check if log group exists
echo -e "\n📝 Log Group Status:"
aws logs describe-log-groups \
  --log-group-name-prefix "/ecs/celery-workers" \
  --region us-west-1 \
  --query 'logGroups[0].{name: logGroupName, created: creationTime}' \
  --output table || echo "Log group not found!"

# Check IAM role permissions
echo -e "\n🔐 Task Execution Role:"
aws iam get-role \
  --role-name ecsTaskExecutionRole \
  --query 'Role.{RoleName: RoleName, Arn: Arn}' \
  --output table

# Check secrets
echo -e "\n🔑 Secrets Status:"
for secret in "prod/keystone/database-url" "prod/keystone/redis-url"; do
  aws secretsmanager describe-secret \
    --secret-id $secret \
    --region us-west-1 \
    --query '{Name: Name, LastChangedDate: LastChangedDate}' \
    --output table 2>/dev/null || echo "Secret $secret not found!"
done

# Check subnet configuration
echo -e "\n🌐 Subnet Configuration:"
aws ec2 describe-subnets \
  --subnet-ids subnet-0f5c7b0f3323a5bf2 \
  --region us-west-1 \
  --query 'Subnets[0].{SubnetId: SubnetId, VpcId: VpcId, MapPublicIpOnLaunch: MapPublicIpOnLaunch, AvailabilityZone: AvailabilityZone}' \
  --output table

# Test ECR access
echo -e "\n🐳 ECR Repository Status:"
aws ecr describe-repositories \
  --repository-names celery-worker \
  --region us-west-1 \
  --query 'repositories[0].{repositoryUri: repositoryUri, createdAt: createdAt}' \
  --output table

echo -e "\n💡 Common Issues:"
echo "1. Missing environment variables (DATABASE_URL, REDIS_URL)"
echo "2. Network issues - containers can't reach ECR/CloudWatch/RDS"
echo "3. Insufficient memory for 4 concurrent workers"
echo "4. Missing IAM permissions for secrets/logs"
echo "5. Health check failing immediately"
