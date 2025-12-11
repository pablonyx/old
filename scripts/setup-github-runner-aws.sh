#!/bin/bash
set -e

# Quick setup script for GitHub Actions self-hosted runner

echo "🚀 GitHub Actions Self-Hosted Runner Setup"
echo "========================================="
echo ""
echo "This will set up a self-hosted runner to bypass GitHub Actions minute limits."
echo ""

# Function to setup runner on existing EC2 instance
setup_on_existing() {
    local host=$1
    echo "📦 Setting up runner on $host..."

    ssh -o StrictHostKeyChecking=no ec2-user@$host 'bash -s' << 'EOF'
# Create runner directory
mkdir -p ~/github-runner
cd ~/github-runner

# Detect architecture
ARCH=$(uname -m)
if [[ $ARCH == "aarch64" ]]; then
    RUNNER_ARCH="arm64"
    echo "🔄 Detected ARM64 architecture"
else
    RUNNER_ARCH="x64"
    echo "🔄 Detected x64 architecture"
fi

# Download appropriate runner
RUNNER_VERSION="2.321.0"
RUNNER_FILE="actions-runner-linux-${RUNNER_ARCH}-${RUNNER_VERSION}.tar.gz"
echo "📥 Downloading $RUNNER_FILE..."

curl -o $RUNNER_FILE -L \
  "https://github.com/actions/runner/releases/download/v${RUNNER_VERSION}/${RUNNER_FILE}"

# Extract
tar xzf ./$RUNNER_FILE
rm $RUNNER_FILE

# Install dependencies
echo "📦 Installing dependencies..."
sudo yum install -y docker git

# Ensure docker is running
sudo systemctl start docker
sudo systemctl enable docker
sudo usermod -aG docker $USER

echo "✅ Runner software installed successfully!"
echo ""
echo "📝 Next steps to complete setup:"
echo "1. Get a registration token from:"
echo "   https://github.com/organizations/withkeystone/settings/actions/runners/new"
echo ""
echo "2. SSH to the server:"
echo "   ssh ec2-user@$HOSTNAME"
echo ""
echo "3. Configure the runner:"
echo "   cd ~/github-runner"
echo "   ./config.sh --url https://github.com/withkeystone --token YOUR_TOKEN --name aws-runner-1 --labels self-hosted,aws,${RUNNER_ARCH}"
echo ""
echo "4. Install and start as a service:"
echo "   sudo ./svc.sh install"
echo "   sudo ./svc.sh start"
echo ""
echo "5. Update your workflows to use: runs-on: self-hosted"
EOF
}

# Menu
echo "Choose setup option:"
echo "1. Use API server temporarily (fastest - not recommended for production)"
echo "2. Launch new dedicated runner instance"
echo "3. Check other existing instance"
echo ""
read -p "Enter choice (1-3): " choice

case $choice in
    1)
        echo "⚡ Setting up on API server (temporary solution)..."
        setup_on_existing "api.withkeystone.com"
        ;;
    2)
        echo "🚀 Launching new runner instance..."
        echo "This will create a t3.large instance ($0.0832/hour)"
        read -p "Continue? (y/n): " confirm
        if [[ $confirm == "y" ]]; then
            # Launch new instance
            INSTANCE_ID=$(aws ec2 run-instances \
                --region us-west-1 \
                --image-id ami-0d5eff06f840b45e9 \
                --instance-type t3.large \
                --key-name your-key-name \
                --security-group-ids sg-xxxxx \
                --subnet-id subnet-xxxxx \
                --tag-specifications 'ResourceType=instance,Tags=[{Key=Name,Value=github-runner-1}]' \
                --query 'Instances[0].InstanceId' \
                --output text)

            echo "Instance launched: $INSTANCE_ID"
            echo "Waiting for instance to be ready..."
            aws ec2 wait instance-running --instance-ids $INSTANCE_ID --region us-west-1

            # Get public IP
            PUBLIC_IP=$(aws ec2 describe-instances \
                --instance-ids $INSTANCE_ID \
                --region us-west-1 \
                --query 'Reservations[0].Instances[0].PublicIpAddress' \
                --output text)

            echo "Instance ready at: $PUBLIC_IP"
            sleep 30  # Wait for SSH
            setup_on_existing $PUBLIC_IP
        fi
        ;;
    3)
        echo "🔍 Checking other instance..."
        OTHER_IP=$(aws ec2 describe-instances \
            --region us-west-1 \
            --instance-ids i-0e0ba1d5b41e2f03c \
            --query 'Reservations[0].Instances[0].PublicIpAddress' \
            --output text)
        echo "Found instance at: $OTHER_IP"
        echo "Would you like to use this instance? (y/n): "
        read confirm
        if [[ $confirm == "y" ]]; then
            setup_on_existing $OTHER_IP
        fi
        ;;
esac

echo ""
echo "🎯 Quick Test:"
echo "After setup, create a test workflow:"
echo ""
echo "name: Test Self-Hosted"
echo "on: workflow_dispatch"
echo "jobs:"
echo "  test:"
echo "    runs-on: self-hosted"
echo "    steps:"
echo "      - run: echo 'Hello from self-hosted runner!'"
