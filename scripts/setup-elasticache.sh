#!/bin/bash
set -e

# Configuration
AWS_REGION="us-west-1"
CLUSTER_ID="keystone-redis"
CACHE_SUBNET_GROUP="keystone-cache-subnet"
PARAMETER_GROUP="keystone-redis-params"
SECURITY_GROUP_NAME="keystone-redis-sg"

echo "🚀 Setting up ElastiCache Redis for Keystone Platform"
echo "=================================================="

# Get default VPC
echo "🔍 Getting VPC information..."
VPC_ID=$(aws ec2 describe-vpcs --filters "Name=isDefault,Values=true" --query "Vpcs[0].VpcId" --output text --region ${AWS_REGION})
echo "Using VPC: ${VPC_ID}"

# Get subnets
echo "🔍 Getting subnet information..."
SUBNET_IDS=$(aws ec2 describe-subnets --filters "Name=vpc-id,Values=${VPC_ID}" --query "Subnets[*].SubnetId" --output text --region ${AWS_REGION})
SUBNET_ARRAY=($SUBNET_IDS)
echo "Found ${#SUBNET_ARRAY[@]} subnets"

# Create cache subnet group
echo "📋 Creating cache subnet group..."
aws elasticache create-cache-subnet-group \
  --cache-subnet-group-name ${CACHE_SUBNET_GROUP} \
  --cache-subnet-group-description "Subnet group for Keystone Redis" \
  --subnet-ids ${SUBNET_ARRAY[@]} \
  --region ${AWS_REGION} 2>/dev/null || echo "Subnet group already exists"

# Create parameter group for Redis 7.0
echo "⚙️ Creating parameter group..."
aws elasticache create-cache-parameter-group \
  --cache-parameter-group-name ${PARAMETER_GROUP} \
  --cache-parameter-group-family redis7 \
  --description "Custom parameters for Keystone Redis" \
  --region ${AWS_REGION} 2>/dev/null || echo "Parameter group already exists"

# Create security group
echo "🔒 Creating security group..."
SG_ID=$(aws ec2 create-security-group \
  --group-name ${SECURITY_GROUP_NAME} \
  --description "Security group for Keystone Redis cluster" \
  --vpc-id ${VPC_ID} \
  --region ${AWS_REGION} \
  --output text --query 'GroupId' 2>/dev/null || \
  aws ec2 describe-security-groups \
    --filters "Name=group-name,Values=${SECURITY_GROUP_NAME}" \
    --query "SecurityGroups[0].GroupId" \
    --output text --region ${AWS_REGION})

echo "Security Group ID: ${SG_ID}"

# Allow Redis port from within VPC
echo "🔓 Configuring security group rules..."
VPC_CIDR=$(aws ec2 describe-vpcs --vpc-ids ${VPC_ID} --query "Vpcs[0].CidrBlock" --output text --region ${AWS_REGION})
aws ec2 authorize-security-group-ingress \
  --group-id ${SG_ID} \
  --protocol tcp \
  --port 6379 \
  --source-group ${SG_ID} \
  --region ${AWS_REGION} 2>/dev/null || echo "Ingress rule already exists"

# Also allow from default security group (for EC2 instances)
DEFAULT_SG=$(aws ec2 describe-security-groups \
  --filters "Name=vpc-id,Values=${VPC_ID}" "Name=group-name,Values=default" \
  --query "SecurityGroups[0].GroupId" \
  --output text --region ${AWS_REGION})

aws ec2 authorize-security-group-ingress \
  --group-id ${SG_ID} \
  --protocol tcp \
  --port 6379 \
  --source-group ${DEFAULT_SG} \
  --region ${AWS_REGION} 2>/dev/null || echo "Default SG rule already exists"

# Create ElastiCache Redis cluster
echo "🚀 Creating ElastiCache Redis cluster..."
echo "This may take 5-10 minutes..."

aws elasticache create-cache-cluster \
  --cache-cluster-id ${CLUSTER_ID} \
  --engine redis \
  --cache-node-type cache.t3.micro \
  --num-cache-nodes 1 \
  --cache-parameter-group-name ${PARAMETER_GROUP} \
  --cache-subnet-group-name ${CACHE_SUBNET_GROUP} \
  --security-group-ids ${SG_ID} \
  --engine-version "7.0" \
  --port 6379 \
  --preferred-maintenance-window "sun:05:00-sun:06:00" \
  --preferred-availability-zone $(echo ${SUBNET_ARRAY[0]} | aws ec2 describe-subnets --subnet-ids $(echo ${SUBNET_ARRAY[0]}) --query "Subnets[0].AvailabilityZone" --output text --region ${AWS_REGION}) \
  --region ${AWS_REGION} \
  --tags "Key=Project,Value=Keystone" "Key=Environment,Value=Production" || echo "Cluster might already exist"

# Wait for cluster to be available
echo "⏳ Waiting for cluster to become available..."
aws elasticache wait cache-cluster-available \
  --cache-cluster-id ${CLUSTER_ID} \
  --region ${AWS_REGION}

# Get cluster endpoint
REDIS_ENDPOINT=$(aws elasticache describe-cache-clusters \
  --cache-cluster-id ${CLUSTER_ID} \
  --show-cache-node-info \
  --region ${AWS_REGION} \
  --query "CacheClusters[0].CacheNodes[0].Endpoint.Address" \
  --output text)

REDIS_PORT=$(aws elasticache describe-cache-clusters \
  --cache-cluster-id ${CLUSTER_ID} \
  --show-cache-node-info \
  --region ${AWS_REGION} \
  --query "CacheClusters[0].CacheNodes[0].Endpoint.Port" \
  --output text)

echo ""
echo "✅ ElastiCache Redis cluster created successfully!"
echo "=================================================="
echo ""
echo "📌 Connection Details:"
echo "  Endpoint: ${REDIS_ENDPOINT}"
echo "  Port: ${REDIS_PORT}"
echo "  Redis URL: redis://${REDIS_ENDPOINT}:${REDIS_PORT}/0"
echo ""
echo "🔧 Next Steps:"
echo "1. Update your .env file:"
echo "   REDIS_URL=redis://${REDIS_ENDPOINT}:${REDIS_PORT}/0"
echo ""
echo "2. Update ECS task definitions with new Redis endpoint"
echo "3. Test connection: redis-cli -h ${REDIS_ENDPOINT} -p ${REDIS_PORT} ping"
echo ""
echo "💡 For high availability, consider upgrading to:"
echo "   - Multi-AZ with automatic failover"
echo "   - Cluster mode for horizontal scaling"
echo "   - Larger instance type for production load"
