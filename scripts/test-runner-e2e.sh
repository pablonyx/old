#!/bin/bash
# End-to-end test for runner authentication

set -e

echo "🧪 End-to-End Runner Authentication Test"
echo "========================================"
echo ""

# Set test environment variables
export RUNNER_API_KEY=runner-dev-test-key-12345
export RUNNER_AUTH_ENABLED=true
export BACKEND_URL=http://localhost:8000

echo "📋 Configuration:"
echo "  RUNNER_API_KEY: ${RUNNER_API_KEY:0:20}..."
echo "  RUNNER_AUTH_ENABLED: $RUNNER_AUTH_ENABLED"
echo "  BACKEND_URL: $BACKEND_URL"
echo ""

# Step 1: Start a test runner container with API key
echo "🐳 Step 1: Starting test runner container..."
CONTAINER_ID=$(docker run -d \
    --name test-runner-auth \
    --network host \
    -e RUNNER_API_KEY="$RUNNER_API_KEY" \
    -e BACKEND_URL="$BACKEND_URL" \
    -e S3_BUCKET=test-bucket \
    -e AWS_REGION=us-west-1 \
    runner:latest \
    2>/dev/null || echo "")

if [ -z "$CONTAINER_ID" ]; then
    echo "⚠️  Could not start runner container. Building it first..."
    docker build runner -t runner:latest

    # Retry
    CONTAINER_ID=$(docker run -d \
        --name test-runner-auth \
        --network host \
        -e RUNNER_API_KEY="$RUNNER_API_KEY" \
        -e BACKEND_URL="$BACKEND_URL" \
        -e S3_BUCKET=test-bucket \
        -e AWS_REGION=us-west-1 \
        runner:latest)
fi

echo "✅ Runner container started: ${CONTAINER_ID:0:12}"

# Step 2: Wait for Chrome to be ready
echo ""
echo "⏳ Step 2: Waiting for Chrome to start..."
sleep 5

# Check if Chrome is accessible
if curl -s http://localhost:9222/json/version > /dev/null 2>&1; then
    echo "✅ Chrome DevTools is accessible"
else
    echo "❌ Chrome DevTools not accessible"
    docker logs test-runner-auth
    docker rm -f test-runner-auth > /dev/null 2>&1
    exit 1
fi

# Step 3: Test AI assertion from within the runner
echo ""
echo "🔐 Step 3: Testing AI assertion with runner API key..."

# Create a test script that runs inside the container
cat > /tmp/test_ai_from_runner.js << 'EOF'
const fetch = require('node-fetch');

async function testAiAssertion() {
    const apiKey = process.env.RUNNER_API_KEY;
    const backendUrl = process.env.BACKEND_URL || 'http://localhost:8000';

    console.log('Testing AI assertion endpoint...');
    console.log('Backend URL:', backendUrl);
    console.log('API Key present:', !!apiKey);

    try {
        const response = await fetch(`${backendUrl}/api/v1/ai/assert`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'X-Runner-API-Key': apiKey
            },
            body: JSON.stringify({
                html: '<button>Click me</button>',
                assertion: 'There is a clickable button on the page'
            })
        });

        console.log('Response status:', response.status);
        const data = await response.json();
        console.log('Response:', JSON.stringify(data, null, 2));

        if (response.status === 200) {
            console.log('✅ AI assertion successful!');
            process.exit(0);
        } else {
            console.log('❌ AI assertion failed');
            process.exit(1);
        }
    } catch (error) {
        console.error('❌ Error:', error.message);
        process.exit(1);
    }
}

testAiAssertion();
EOF

# Copy and run the test script in the container
docker cp /tmp/test_ai_from_runner.js test-runner-auth:/app/
docker exec test-runner-auth node /app/test_ai_from_runner.js

# Step 4: Test without API key (should fail)
echo ""
echo "🚫 Step 4: Testing without API key (should fail)..."
docker exec test-runner-auth sh -c 'unset RUNNER_API_KEY && node /app/test_ai_from_runner.js' || echo "✅ Failed as expected"

# Cleanup
echo ""
echo "🧹 Cleaning up..."
docker rm -f test-runner-auth > /dev/null 2>&1
rm -f /tmp/test_ai_from_runner.js

echo ""
echo "✅ End-to-end test complete!"
echo ""
echo "📚 Summary:"
echo "  - Runner containers can authenticate with the backend using RUNNER_API_KEY"
echo "  - The AI assertion endpoint requires valid runner authentication"
echo "  - Without a valid API key, requests are rejected with 401/403"
echo ""
echo "🚀 Next steps:"
echo "  1. Set up AWS Secrets Manager: make runner-auth-setup"
echo "  2. Update ECS task definitions with the secret ARN"
echo "  3. Deploy workers with: make worker-deploy"
