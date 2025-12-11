#!/usr/bin/env bash
set -euo pipefail

# Test Runner v2 in production-like environment

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"

# Colors
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m'

echo -e "${BLUE}Runner v2 Production Test${NC}"
echo "========================="

# Step 1: Check Docker image exists
echo -e "\n${BLUE}1. Checking Docker image...${NC}"
if docker images | grep -q "runner.*v2"; then
    echo -e "${GREEN}✓ Runner v2 image found${NC}"
else
    echo -e "${RED}✗ Runner v2 image not found${NC}"
    echo "  Run: ./scripts/build-docker.sh"
    exit 1
fi

# Step 2: Start Runner v2 container
echo -e "\n${BLUE}2. Starting Runner v2 container...${NC}"
CONTAINER_ID=$(docker run -d \
    -p 9222:9222 \
    -e HEADLESS=true \
    -e RUNNER_VERSION=v2 \
    -e LOG_LEVEL=info \
    runner:v2)

echo "Container ID: ${CONTAINER_ID:0:12}"

# Wait for container to be ready
echo -n "Waiting for Runner v2 to start"
for i in {1..30}; do
    if curl -s http://localhost:9222/health >/dev/null 2>&1; then
        echo -e "\n${GREEN}✓ Runner v2 is ready${NC}"
        break
    fi
    echo -n "."
    sleep 1
done

# Step 3: Create test file
echo -e "\n${BLUE}3. Creating test file...${NC}"
TEST_FILE="/tmp/runner-v2-test.yaml"
cat > "$TEST_FILE" << 'EOF'
# Simple production test
- verb: GOTO
  args:
    url: "https://example.com"

- verb: PAGE_CHECK
  args:
    checks:
      status: 200
      title:
        contains: "Example"

- verb: AI_ASSERTION
  args:
    assertion: "The page displays 'Example Domain' as the main heading"

- verb: STORE
  args:
    variableName: PAGE_TITLE
    extractionMethod: javascript
    javascriptCode: "document.title"

- verb: AI_ASSERTION
  args:
    assertion: "The page title '{{PAGE_TITLE}}' contains the word Example"
EOF

echo -e "${GREEN}✓ Test file created: $TEST_FILE${NC}"

# Step 4: Run test
echo -e "\n${BLUE}4. Running test...${NC}"
cd "$PROJECT_ROOT/runner-v2"

if ./test-runner.mjs "$TEST_FILE"; then
    echo -e "${GREEN}✓ Test passed!${NC}"
    TEST_RESULT=0
else
    echo -e "${RED}✗ Test failed${NC}"
    TEST_RESULT=1
fi

# Step 5: Check container logs
echo -e "\n${BLUE}5. Container logs:${NC}"
docker logs --tail 20 "$CONTAINER_ID"

# Step 6: Test WebSocket connection
echo -e "\n${BLUE}6. Testing WebSocket connection...${NC}"
if command -v wscat &> /dev/null; then
    echo '{"type":"ping"}' | wscat -c ws://localhost:9222/control -x 2>/dev/null | head -1
    echo -e "${GREEN}✓ WebSocket connection successful${NC}"
else
    echo -e "${YELLOW}! wscat not installed, skipping WebSocket test${NC}"
fi

# Step 7: Cleanup
echo -e "\n${BLUE}7. Cleaning up...${NC}"
docker stop "$CONTAINER_ID" >/dev/null
docker rm "$CONTAINER_ID" >/dev/null
rm -f "$TEST_FILE"
echo -e "${GREEN}✓ Cleanup complete${NC}"

# Summary
echo -e "\n${BLUE}Summary${NC}"
echo "======="
if [ $TEST_RESULT -eq 0 ]; then
    echo -e "${GREEN}✓ Runner v2 is ready for production!${NC}"
    echo
    echo "Next steps:"
    echo "1. Push Docker image to registry:"
    echo "   docker tag runner:v2 myregistry.com/runner:v2"
    echo "   docker push myregistry.com/runner:v2"
    echo
    echo "2. Update backend environment:"
    echo "   RUNNER_VERSION=v2"
    echo "   RUNNER_IMAGE=myregistry.com/runner:v2"
    echo
    echo "3. Run a real test:"
    echo "   make test-single TEST_ID=your-test-id"
else
    echo -e "${RED}✗ Issues found, please check the logs${NC}"
    exit 1
fi
