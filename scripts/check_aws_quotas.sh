#!/bin/bash
# Script to check AWS quotas and request increases

set -e

echo "🔍 Checking AWS Service Quotas for Keystone Platform"
echo "==================================================="

REGION="us-west-2"
ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)

echo "Account ID: $ACCOUNT_ID"
echo "Region: $REGION"

# Function to check quota
check_quota() {
    local service_code=$1
    local quota_code=$2
    local quota_name=$3

    echo -e "\n📊 Checking $quota_name..."

    # Get current quota value
    quota_value=$(aws service-quotas get-service-quota \
        --service-code $service_code \
        --quota-code $quota_code \
        --region $REGION \
        --query 'Quota.Value' \
        --output text 2>/dev/null || echo "N/A")

    # Get current usage
    echo "  Current Quota: $quota_value"

    # Check if there's a pending request
    pending=$(aws service-quotas list-requested-service-quota-change-history \
        --service-code $service_code \
        --region $REGION \
        --query "RequestedQuotas[?QuotaCode=='$quota_code' && Status=='PENDING']" \
        --output json | jq length)

    if [ "$pending" -gt 0 ]; then
        echo "  ⚠️  Pending quota increase request exists"
    fi
}

# Check Fargate vCPU quota
check_quota "fargate" "L-3032A538" "Fargate On-Demand vCPU resource count"

# Check Fargate memory quota
check_quota "fargate" "L-30279F15" "Fargate On-Demand memory resource count"

# Check EC2 running instances
check_quota "ec2" "L-1216C47A" "Running On-Demand Standard instances"

# Check CloudWatch alarms
check_quota "monitoring" "L-A2E7B3C4" "Number of CloudWatch alarms"

# Check current Fargate usage
echo -e "\n📈 Current Fargate Usage:"
aws ecs list-clusters --region $REGION --query 'clusterArns[]' --output text | while read cluster_arn; do
    cluster_name=$(echo $cluster_arn | awk -F'/' '{print $NF}')
    echo -e "\nCluster: $cluster_name"

    # Get running task count
    task_count=$(aws ecs list-tasks --cluster $cluster_name --region $REGION --query 'taskArns | length(@)' --output text)
    echo "  Running tasks: $task_count"

    # Calculate approximate vCPU usage (assuming 2 vCPU per task)
    vcpu_usage=$((task_count * 2))
    echo "  Estimated vCPU usage: $vcpu_usage"
done

echo -e "\n🎯 Recommended Quota Increases for 100+ Users:"
echo "=============================================="
echo "1. Fargate On-Demand vCPU: Increase to 500 (from default 6)"
echo "2. Fargate On-Demand Memory: Increase to 1000 GB"
echo "3. EC2 Running Instances: Increase to 50"
echo "4. CloudWatch Alarms: Increase to 500"

echo -e "\n📝 To Request Quota Increases:"
echo "============================="
echo "Option 1: Use AWS Console"
echo "  - Go to: https://console.aws.amazon.com/servicequotas/home"
echo "  - Select the service and quota"
echo "  - Click 'Request quota increase'"

echo -e "\nOption 2: Use AWS CLI"
echo "Example command to request Fargate vCPU increase:"
cat << 'EOF'

aws service-quotas request-service-quota-increase \
    --service-code fargate \
    --quota-code L-3032A538 \
    --desired-value 500 \
    --region us-west-2

EOF

echo -e "\n⏱️  Note: Quota increases typically take 1-2 business days to process"
