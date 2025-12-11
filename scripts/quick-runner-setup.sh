#!/bin/bash
# Quick GitHub Actions Runner Setup - Just run this!

TOKEN="${1:-}"
if [ -z "$TOKEN" ]; then
    echo "❌ Please provide your runner token as an argument"
    echo "Usage: ./scripts/quick-runner-setup.sh YOUR_RUNNER_TOKEN"
    echo ""
    echo "Get your token from: https://github.com/organizations/withkeystone/settings/actions/runners/new"
    exit 1
fi

echo "🚀 Setting up GitHub Actions runner on API server..."

# SSH and setup in one command
ssh -o StrictHostKeyChecking=no ec2-user@api.withkeystone.com "
    # Download and extract runner
    mkdir -p ~/github-runner && cd ~/github-runner
    curl -o runner.tar.gz -L https://github.com/actions/runner/releases/download/v2.321.0/actions-runner-linux-arm64-2.321.0.tar.gz
    tar xzf runner.tar.gz && rm runner.tar.gz

    # Configure runner
    ./config.sh --url https://github.com/withkeystone \
        --token $TOKEN \
        --name aws-api-runner \
        --labels self-hosted,aws,arm64 \
        --unattended \
        --replace

    # Install and start as service
    sudo ./svc.sh install
    sudo ./svc.sh start

    echo '✅ Runner installed and started!'
"

echo ""
echo "🎉 Setup complete! Your runner is now active."
echo ""
echo "📝 Update your workflows to use: runs-on: self-hosted"
echo ""
echo "Example:"
echo "  jobs:"
echo "    deploy:"
echo "      runs-on: self-hosted  # <-- Change from ubuntu-latest"
