#!/bin/bash
# Setup self-hosted runner for GitHub Actions

RUNNER_NAME="${1:-keystone-runner-$(hostname)}"
RUNNER_LABELS="${2:-self-hosted,Linux,X64}"

echo "🚀 Setting up self-hosted runner: $RUNNER_NAME"

# Create runner directory
mkdir -p ~/actions-runner
cd ~/actions-runner

# Download the latest runner package
echo "📦 Downloading runner package..."
curl -o actions-runner-linux-x64-2.321.0.tar.gz -L https://github.com/actions/runner/releases/download/v2.321.0/actions-runner-linux-x64-2.321.0.tar.gz

# Extract the installer
tar xzf ./actions-runner-linux-x64-2.321.0.tar.gz

echo "🔧 Configure the runner by running:"
echo "cd ~/actions-runner"
echo "./config.sh --url https://github.com/withkeystone --token YOUR_RUNNER_TOKEN"
echo ""
echo "Get your token from: https://github.com/organizations/withkeystone/settings/actions/runners/new"
echo ""
echo "Then start the runner with:"
echo "./run.sh"
