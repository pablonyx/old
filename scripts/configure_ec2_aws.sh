#!/bin/bash
# Configure AWS credentials on EC2 instance

echo "🔧 Configuring AWS credentials on EC2 instance..."

# Check if AWS credentials are provided via environment variables
if [ -z "$AWS_ACCESS_KEY_ID" ] || [ -z "$AWS_SECRET_ACCESS_KEY" ]; then
    echo "❌ Error: AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY must be set as environment variables"
    echo "Usage: AWS_ACCESS_KEY_ID=xxx AWS_SECRET_ACCESS_KEY=yyy ./configure_ec2_aws.sh"
    exit 1
fi

ssh -i ~/STD2.pem ec2-user@13.56.224.131 'bash -s' << EOF
# Create AWS credentials directory
mkdir -p ~/.aws

# Create credentials file
cat > ~/.aws/credentials << CRED
[default]
aws_access_key_id = $AWS_ACCESS_KEY_ID
aws_secret_access_key = $AWS_SECRET_ACCESS_KEY
CRED

# Create config file
cat > ~/.aws/config << 'CONFIG'
[default]
region = us-west-1
CONFIG

# Set permissions
chmod 600 ~/.aws/credentials
chmod 600 ~/.aws/config

# Test credentials
echo "✅ Testing AWS credentials..."
aws sts get-caller-identity

# Test ECR access
echo "✅ Testing ECR access..."
aws ecr get-login-password --region us-west-1 | docker login --username AWS --password-stdin 157466816238.dkr.ecr.us-west-1.amazonaws.com

echo "✅ AWS credentials configured successfully!"
EOF

echo ""
echo "🎯 Next step: Add runner authentication to EC2"
echo "Run: bash scripts/configure_ec2_runner_auth.sh"
