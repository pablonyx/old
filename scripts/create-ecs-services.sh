#!/bin/bash
set -e

AWS_REGION="us-west-2"

# Get the default VPC and subnets
echo "🔍 Getting network configuration..."
VPC_ID=$(aws ec2 describe-vpcs --filters "Name=isDefault,Values=true" --query "Vpcs[0].VpcId" --output text --region ${AWS_REGION})
SUBNETS=$(aws ec2 describe-subnets --filters "Name=vpc-id,Values=${VPC_ID}" --query "Subnets[*].SubnetId" --output text --region ${AWS_REGION})
SUBNET_LIST=$(echo $SUBNETS | tr ' ' ',')

# Create security group for workers
echo "🔒 Creating security group..."
SG_ID=$(aws ec2 create-security-group \
  --group-name celery-workers-sg \
  --description "Security group for Celery workers" \
  --vpc-id ${VPC_ID} \
  --region ${AWS_REGION} \
  --output text --query 'GroupId' 2>/dev/null || \
  aws ec2 describe-security-groups \
    --filters "Name=group-name,Values=celery-workers-sg" \
    --query "SecurityGroups[0].GroupId" \
    --output text --region ${AWS_REGION})

# Allow outbound traffic
aws ec2 authorize-security-group-egress \
  --group-id ${SG_ID} \
  --protocol all \
  --cidr 0.0.0.0/0 \
  --region ${AWS_REGION} 2>/dev/null || true

echo "📊 Creating ECS services..."

# Create runs worker service
aws ecs create-service \
  --cluster workers-cluster \
  --service-name celery-runs-worker \
  --task-definition celery-runs-worker:1 \
  --desired-count 2 \
  --launch-type FARGATE \
  --network-configuration "awsvpcConfiguration={subnets=[${SUBNET_LIST}],securityGroups=[${SG_ID}],assignPublicIp=ENABLED}" \
  --region ${AWS_REGION} || echo "Service celery-runs-worker already exists"

# Create suite-runs worker service
aws ecs create-service \
  --cluster workers-cluster \
  --service-name celery-suite-runs-worker \
  --task-definition celery-suite-runs-worker:1 \
  --desired-count 1 \
  --launch-type FARGATE \
  --network-configuration "awsvpcConfiguration={subnets=[${SUBNET_LIST}],securityGroups=[${SG_ID}],assignPublicIp=ENABLED}" \
  --region ${AWS_REGION} || echo "Service celery-suite-runs-worker already exists"

echo "✅ ECS services created!"
echo ""
echo "Security Group ID: ${SG_ID}"
echo "Subnet IDs: ${SUBNET_LIST}"
