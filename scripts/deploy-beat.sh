#!/bin/bash
set -e

# Configuration
AWS_ACCOUNT_ID="157466816238"
AWS_REGION="us-west-1"
ECR_REPOSITORY="celery-worker"
CLUSTER_NAME="keystone-cluster"

echo "🚀 Deploying Celery Beat scheduler..."

# Check if the beat task definition exists
echo "📋 Checking for existing beat task definition..."
TASK_DEF_EXISTS=$(aws ecs list-task-definitions --family-prefix celery-beat --region ${AWS_REGION} --query 'taskDefinitionArns[0]' --output text 2>/dev/null || echo "None")

if [ "$TASK_DEF_EXISTS" == "None" ]; then
    echo "📝 Creating new beat task definition..."

    # Create the task definition
    aws ecs register-task-definition \
        --family celery-beat \
        --task-role-arn arn:aws:iam::${AWS_ACCOUNT_ID}:role/ecsTaskExecutionRole \
        --execution-role-arn arn:aws:iam::${AWS_ACCOUNT_ID}:role/ecsTaskExecutionRole \
        --network-mode awsvpc \
        --requires-compatibilities FARGATE \
        --cpu "256" \
        --memory "512" \
        --container-definitions '[{
            "name": "beat",
            "image": "'${AWS_ACCOUNT_ID}'.dkr.ecr.'${AWS_REGION}'.amazonaws.com/'${ECR_REPOSITORY}':latest",
            "essential": true,
            "command": ["celery", "-A", "backend.app.tasks", "beat", "-l", "info", "--scheduler", "celery.beat:PersistentScheduler"],
            "environment": [
                {"name": "PYTHONPATH", "value": "/app"},
                {"name": "REDIS_URL", "value": "redis://keystone-redis.vpo9py.0001.usw1.cache.amazonaws.com:6379/0"},
                {"name": "DATABASE_URL", "value": "postgresql://keystone_prod:CmndcD4Kl7cWRRuPF7@keystone-prod-db.cjzg1qg0vkqj.us-west-1.rds.amazonaws.com:5432/keystone_prod"},
                {"name": "BACKEND_URL", "value": "https://api.withkeystone.com"},
                {"name": "CONTAINER_MODE", "value": "fargate"},
                {"name": "POOL_MANAGER_ENABLED", "value": "true"}
            ],
            "logConfiguration": {
                "logDriver": "awslogs",
                "options": {
                    "awslogs-group": "/ecs/celery-beat",
                    "awslogs-region": "'${AWS_REGION}'",
                    "awslogs-stream-prefix": "ecs"
                }
            }
        }]' \
        --region ${AWS_REGION}
else
    echo "✅ Beat task definition already exists"
fi

# Create log group if it doesn't exist
echo "📜 Creating CloudWatch log group..."
aws logs create-log-group --log-group-name /ecs/celery-beat --region ${AWS_REGION} 2>/dev/null || echo "Log group already exists"

# Check if the beat service exists
SERVICE_EXISTS=$(aws ecs describe-services --cluster ${CLUSTER_NAME} --services celery-beat --region ${AWS_REGION} --query 'services[0].status' --output text 2>/dev/null || echo "None")

if [ "$SERVICE_EXISTS" == "None" ] || [ "$SERVICE_EXISTS" == "INACTIVE" ]; then
    echo "🎯 Creating new beat service..."

    # Get subnet and security group from existing worker service
    echo "🔍 Getting network configuration from existing worker service..."
    NETWORK_CONFIG=$(aws ecs describe-services \
        --cluster ${CLUSTER_NAME} \
        --services celery-runs-worker \
        --region ${AWS_REGION} \
        --query 'services[0].networkConfiguration.awsvpcConfiguration' \
        --output json)

    SUBNETS=$(echo $NETWORK_CONFIG | jq -r '.subnets | join(",")')
    SECURITY_GROUPS=$(echo $NETWORK_CONFIG | jq -r '.securityGroups | join(",")')

    # Create the service
    aws ecs create-service \
        --cluster ${CLUSTER_NAME} \
        --service-name celery-beat \
        --task-definition celery-beat \
        --desired-count 1 \
        --launch-type FARGATE \
        --network-configuration "awsvpcConfiguration={subnets=[$SUBNETS],securityGroups=[$SECURITY_GROUPS],assignPublicIp=ENABLED}" \
        --region ${AWS_REGION}

    echo "✅ Beat service created successfully!"
else
    echo "🔄 Updating existing beat service..."

    # Force new deployment
    aws ecs update-service \
        --cluster ${CLUSTER_NAME} \
        --service celery-beat \
        --force-new-deployment \
        --region ${AWS_REGION}

    echo "✅ Beat service updated successfully!"
fi

# Wait for service to stabilize
echo "⏳ Waiting for beat service to stabilize..."
aws ecs wait services-stable \
    --cluster ${CLUSTER_NAME} \
    --services celery-beat \
    --region ${AWS_REGION}

echo "✅ Celery Beat deployment complete!"

# Check service status
echo "📊 Beat service status:"
aws ecs describe-services \
    --cluster ${CLUSTER_NAME} \
    --services celery-beat \
    --region ${AWS_REGION} \
    --query 'services[0].{Status:status,Running:runningCount,Desired:desiredCount}' \
    --output table
