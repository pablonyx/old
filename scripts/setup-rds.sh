#!/bin/bash
set -e

# Configuration - Edit these as needed
AWS_REGION="${AWS_REGION:-us-west-1}"
DB_INSTANCE_ID="${DB_INSTANCE_ID:-keystone-postgres}"
DB_INSTANCE_CLASS="${DB_INSTANCE_CLASS:-db.t3.small}"
DB_ENGINE="postgres"
DB_ENGINE_VERSION="15.7"
DB_NAME="${DB_NAME:-keystone}"
DB_MASTER_USERNAME="${DB_MASTER_USERNAME:-postgres}"
DB_MASTER_PASSWORD="${DB_MASTER_PASSWORD:-$(openssl rand -base64 32 | tr -d '=' | tr -d '/' | cut -c1-20)}"
DB_ALLOCATED_STORAGE="${DB_ALLOCATED_STORAGE:-20}"
DB_SUBNET_GROUP="${DB_SUBNET_GROUP:-keystone-db-subnet}"
SECURITY_GROUP_NAME="${SECURITY_GROUP_NAME:-keystone-rds-sg}"
MULTI_AZ="${MULTI_AZ:-false}"
PUBLICLY_ACCESSIBLE="${PUBLICLY_ACCESSIBLE:-false}"

echo "🚀 Setting up RDS PostgreSQL for Keystone Platform"
echo "=================================================="
echo ""
echo "Configuration:"
echo "  Region: ${AWS_REGION}"
echo "  Instance: ${DB_INSTANCE_CLASS}"
echo "  Multi-AZ: ${MULTI_AZ}"
echo "  Storage: ${DB_ALLOCATED_STORAGE} GB"
echo "  Database: ${DB_NAME}"
echo "  Username: ${DB_MASTER_USERNAME}"
echo ""

# Save password for later reference
echo "${DB_MASTER_PASSWORD}" > .rds-password
chmod 600 .rds-password
echo "📝 Password saved to .rds-password (keep this safe!)"

# Get VPC information
echo ""
echo "🔍 Getting VPC information..."
VPC_ID=$(aws ec2 describe-vpcs --filters "Name=isDefault,Values=true" --query "Vpcs[0].VpcId" --output text --region ${AWS_REGION})
echo "Using VPC: ${VPC_ID}"

# Get subnets
echo "🔍 Getting subnet information..."
SUBNET_IDS=$(aws ec2 describe-subnets --filters "Name=vpc-id,Values=${VPC_ID}" --query "Subnets[*].SubnetId" --output text --region ${AWS_REGION})
SUBNET_ARRAY=($SUBNET_IDS)
echo "Found ${#SUBNET_ARRAY[@]} subnets"

# Create DB subnet group
echo ""
echo "📋 Creating DB subnet group..."
aws rds create-db-subnet-group \
  --db-subnet-group-name ${DB_SUBNET_GROUP} \
  --db-subnet-group-description "Subnet group for Keystone RDS" \
  --subnet-ids ${SUBNET_ARRAY[@]} \
  --region ${AWS_REGION} 2>/dev/null || echo "DB subnet group already exists"

# Create security group
echo "🔒 Creating security group..."
SG_ID=$(aws ec2 create-security-group \
  --group-name ${SECURITY_GROUP_NAME} \
  --description "Security group for Keystone RDS PostgreSQL" \
  --vpc-id ${VPC_ID} \
  --region ${AWS_REGION} \
  --output text --query 'GroupId' 2>/dev/null || \
  aws ec2 describe-security-groups \
    --filters "Name=group-name,Values=${SECURITY_GROUP_NAME}" \
    --query "SecurityGroups[0].GroupId" \
    --output text --region ${AWS_REGION})

echo "Security Group ID: ${SG_ID}"

# Allow PostgreSQL port from within VPC
echo "🔓 Configuring security group rules..."

# Allow from the security group itself
aws ec2 authorize-security-group-ingress \
  --group-id ${SG_ID} \
  --protocol tcp \
  --port 5432 \
  --source-group ${SG_ID} \
  --region ${AWS_REGION} 2>/dev/null || echo "Self-reference rule already exists"

# Allow from default security group (for EC2 instances)
DEFAULT_SG=$(aws ec2 describe-security-groups \
  --filters "Name=vpc-id,Values=${VPC_ID}" "Name=group-name,Values=default" \
  --query "SecurityGroups[0].GroupId" \
  --output text --region ${AWS_REGION})

aws ec2 authorize-security-group-ingress \
  --group-id ${SG_ID} \
  --protocol tcp \
  --port 5432 \
  --source-group ${DEFAULT_SG} \
  --region ${AWS_REGION} 2>/dev/null || echo "Default SG rule already exists"

# Allow from Celery workers security group if it exists
CELERY_SG=$(aws ec2 describe-security-groups \
  --filters "Name=group-name,Values=celery-workers-sg" \
  --query "SecurityGroups[0].GroupId" \
  --output text --region ${AWS_REGION} 2>/dev/null || echo "")

if [ -n "$CELERY_SG" ] && [ "$CELERY_SG" != "None" ]; then
  aws ec2 authorize-security-group-ingress \
    --group-id ${SG_ID} \
    --protocol tcp \
    --port 5432 \
    --source-group ${CELERY_SG} \
    --region ${AWS_REGION} 2>/dev/null || echo "Celery SG rule already exists"
  echo "✅ Added rule for Celery workers"
fi

# Create RDS instance
echo ""
echo "🚀 Creating RDS PostgreSQL instance..."
echo "This may take 10-15 minutes..."

aws rds create-db-instance \
  --db-instance-identifier ${DB_INSTANCE_ID} \
  --db-instance-class ${DB_INSTANCE_CLASS} \
  --engine ${DB_ENGINE} \
  --engine-version ${DB_ENGINE_VERSION} \
  --master-username ${DB_MASTER_USERNAME} \
  --master-user-password "${DB_MASTER_PASSWORD}" \
  --allocated-storage ${DB_ALLOCATED_STORAGE} \
  --db-subnet-group-name ${DB_SUBNET_GROUP} \
  --vpc-security-group-ids ${SG_ID} \
  --db-name ${DB_NAME} \
  --backup-retention-period 7 \
  --preferred-backup-window "03:00-04:00" \
  --preferred-maintenance-window "sun:04:00-sun:05:00" \
  $([ "$MULTI_AZ" = "true" ] && echo "--multi-az" || echo "--no-multi-az") \
  $([ "$PUBLICLY_ACCESSIBLE" = "true" ] && echo "--publicly-accessible" || echo "--no-publicly-accessible") \
  --storage-type gp3 \
  --storage-encrypted \
  --enable-performance-insights \
  --performance-insights-retention-period 7 \
  --region ${AWS_REGION} \
  --tags "Key=Project,Value=Keystone" "Key=Environment,Value=Production" || echo "DB instance might already exist"

# Wait for instance to be available
echo ""
echo "⏳ Waiting for RDS instance to become available..."
echo "You can check progress at: https://console.aws.amazon.com/rds/"
aws rds wait db-instance-available \
  --db-instance-identifier ${DB_INSTANCE_ID} \
  --region ${AWS_REGION}

# Get instance endpoint
DB_ENDPOINT=$(aws rds describe-db-instances \
  --db-instance-identifier ${DB_INSTANCE_ID} \
  --region ${AWS_REGION} \
  --query "DBInstances[0].Endpoint.Address" \
  --output text)

DB_PORT=$(aws rds describe-db-instances \
  --db-instance-identifier ${DB_INSTANCE_ID} \
  --region ${AWS_REGION} \
  --query "DBInstances[0].Endpoint.Port" \
  --output text)

echo ""
echo "✅ RDS PostgreSQL instance created successfully!"
echo "=================================================="
echo ""
echo "📌 Connection Details:"
echo "  Endpoint: ${DB_ENDPOINT}"
echo "  Port: ${DB_PORT}"
echo "  Database: ${DB_NAME}"
echo "  Username: ${DB_MASTER_USERNAME}"
echo "  Password: (saved in .rds-password)"
echo ""
echo "📝 Database URL:"
echo "  postgresql://${DB_MASTER_USERNAME}:<password>@${DB_ENDPOINT}:${DB_PORT}/${DB_NAME}"
echo ""
echo "🔧 Test connection:"
echo "  psql -h ${DB_ENDPOINT} -p ${DB_PORT} -U ${DB_MASTER_USERNAME} -d ${DB_NAME}"
echo ""
echo "💡 Security Notes:"
echo "  - Database is only accessible within VPC"
echo "  - Automated backups enabled (7 days retention)"
echo "  - Storage encryption enabled"
echo "  - Performance Insights enabled"
