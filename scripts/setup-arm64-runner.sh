#!/bin/bash
# Script to set up self-hosted ARM64 GitHub Actions runner

echo "🚀 Setting up ARM64 GitHub Actions Runner"
echo "========================================"

# Check if running on macOS
if [[ "$OSTYPE" != "darwin"* ]]; then
    echo "❌ This script is designed for macOS (ARM64). For Linux ARM64, please modify accordingly."
    exit 1
fi

# Check if running on ARM64
if [[ "$(uname -m)" != "arm64" ]]; then
    echo "❌ This script requires an ARM64 (Apple Silicon) Mac"
    exit 1
fi

# Get GitHub token
read -p "Enter your GitHub personal access token (with repo scope): " GITHUB_TOKEN
if [ -z "$GITHUB_TOKEN" ]; then
    echo "❌ GitHub token is required"
    exit 1
fi

# Configuration
RUNNER_VERSION="2.311.0"
RUNNER_DIR="$HOME/actions-runner"
REPO_URL="https://github.com/withkeystone/platform"

# Create runner directory
mkdir -p "$RUNNER_DIR"
cd "$RUNNER_DIR"

# Download runner
echo "📥 Downloading GitHub Actions runner v$RUNNER_VERSION..."
curl -o actions-runner-osx-arm64-$RUNNER_VERSION.tar.gz -L \
    https://github.com/actions/runner/releases/download/v$RUNNER_VERSION/actions-runner-osx-arm64-$RUNNER_VERSION.tar.gz

# Extract
echo "📦 Extracting runner..."
tar xzf ./actions-runner-osx-arm64-$RUNNER_VERSION.tar.gz

# Configure runner
echo "🔧 Configuring runner..."
./config.sh --url "$REPO_URL" \
    --token "$GITHUB_TOKEN" \
    --name "mac-arm64-$(hostname)" \
    --labels "self-hosted,macOS,ARM64" \
    --work "_work"

# Create launch agent for automatic startup
echo "🚀 Creating launch agent for automatic startup..."
cat > ~/Library/LaunchAgents/actions.runner.withkeystone.platform.plist << EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key>
    <string>actions.runner.withkeystone.platform</string>
    <key>ProgramArguments</key>
    <array>
        <string>$RUNNER_DIR/run.sh</string>
    </array>
    <key>WorkingDirectory</key>
    <string>$RUNNER_DIR</string>
    <key>RunAtLoad</key>
    <true/>
    <key>StandardOutPath</key>
    <string>$RUNNER_DIR/runner.log</string>
    <key>StandardErrorPath</key>
    <string>$RUNNER_DIR/runner.err</string>
</dict>
</plist>
EOF

# Load the launch agent
launchctl load ~/Library/LaunchAgents/actions.runner.withkeystone.platform.plist

echo "✅ Runner setup complete!"
echo ""
echo "📝 Runner is configured as:"
echo "   Name: mac-arm64-$(hostname)"
echo "   Labels: self-hosted, macOS, ARM64"
echo ""
echo "🚀 To start the runner manually:"
echo "   cd $RUNNER_DIR && ./run.sh"
echo ""
echo "🔄 To stop/start the runner service:"
echo "   launchctl stop actions.runner.withkeystone.platform"
echo "   launchctl start actions.runner.withkeystone.platform"
echo ""
echo "📋 To use in GitHub Actions, use:"
echo "   runs-on: [self-hosted, macOS, ARM64]"
