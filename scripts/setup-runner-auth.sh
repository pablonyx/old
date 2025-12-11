#!/bin/bash
set -e

echo "🔐 Setting up Runner Authentication"
echo "=================================="

# Configuration
AWS_REGION=${AWS_REGION:-us-west-1}
SECRET_NAME="keystone/runner-api-key"

# Generate a secure API key
generate_api_key() {
    # Generate 32 bytes of random data and encode as base64
    openssl rand -base64 32 | tr -d "=+/" | cut -c1-40
}

# Check if secret already exists
echo "🔍 Checking if secret already exists..."
if aws secretsmanager describe-secret --secret-id $SECRET_NAME --region $AWS_REGION >/dev/null 2>&1; then
    echo "⚠️  Secret $SECRET_NAME already exists!"
    echo "   To update it, use:"
    echo "   aws secretsmanager update-secret --secret-id $SECRET_NAME --secret-string 'new-key-here'"
    echo ""
    echo "   To view current value (be careful!):"
    echo "   aws secretsmanager get-secret-value --secret-id $SECRET_NAME --query SecretString --output text"
    exit 1
fi

# Generate new API key
API_KEY=$(generate_api_key)
echo "🔑 Generated new API key: runner-${API_KEY:0:8}..."

# Create the secret
echo "📤 Creating secret in AWS Secrets Manager..."
aws secretsmanager create-secret \
    --name $SECRET_NAME \
    --description "API key for Keystone test runners to authenticate with backend" \
    --secret-string "runner-$API_KEY" \
    --region $AWS_REGION

echo "✅ Secret created successfully!"
echo ""
echo "📋 Next steps:"
echo "1. Update your .env files with:"
echo "   RUNNER_API_KEY=runner-$API_KEY"
echo ""
echo "2. Update ECS task IAM role to access the secret:"
echo "   Add the following policy to your task execution role:"
echo "   {"
echo "     \"Version\": \"2012-10-17\","
echo "     \"Statement\": [{"
echo "       \"Effect\": \"Allow\","
echo "       \"Action\": \"secretsmanager:GetSecretValue\","
echo "       \"Resource\": \"arn:aws:secretsmanager:$AWS_REGION:*:secret:$SECRET_NAME-*\""
echo "     }]"
echo "   }"
echo ""
echo "3. The secret ARN is:"
SECRET_ARN=$(aws secretsmanager describe-secret --secret-id $SECRET_NAME --region $AWS_REGION --query ARN --output text)
echo "   $SECRET_ARN"
echo ""
echo "4. Test the authentication locally:"
echo "   curl -X POST http://localhost:8000/api/v1/ai/assert \\"
echo "     -H \"X-Runner-API-Key: runner-$API_KEY\" \\"
echo "     -H \"Content-Type: application/json\" \\"
echo "     -d '{\"assertion\": \"test\", \"html\": \"<div>test</div>\"}'"
