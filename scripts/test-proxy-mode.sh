#!/bin/bash
# Test script for Keystone CLI proxy mode

set -e

echo "🧪 Testing Keystone CLI Proxy Mode"
echo "=================================="

# Check if API key is set
if [ -z "$KEYSTONE_API_KEY" ]; then
    echo "❌ Error: KEYSTONE_API_KEY environment variable not set"
    echo "   Set it with: export KEYSTONE_API_KEY=your_api_key"
    exit 1
fi

# Colors for output
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m' # No Color

# Backend URL (default to production)
BACKEND_URL=${KEYSTONE_API_URL:-"https://api.withkeystone.com"}
echo "📡 Backend URL: $BACKEND_URL"

# Build CLI if needed
echo -e "\n${YELLOW}Building CLI...${NC}"
cd packages/keystone-cli
npm run build
cd ../..

# Test 1: Check CLI health
echo -e "\n${YELLOW}Test 1: CLI Health Check${NC}"
npx keystone --version && echo -e "${GREEN}✓ CLI is installed${NC}" || echo -e "${RED}✗ CLI not found${NC}"

# Test 2: Test proxy connection
echo -e "\n${YELLOW}Test 2: Testing Proxy Connection${NC}"
echo "Starting CLI in proxy mode (press Ctrl+C to stop)..."
echo "Once connected, try these in Studio:"
echo "  1. Navigate to http://localhost:3000"
echo "  2. Check if frames are displayed"
echo "  3. Try clicking and typing"
echo ""
echo "Command: keystone start --proxy --backend-url $BACKEND_URL"
echo ""

# Start proxy mode
cd packages/keystone-cli
npx keystone start --proxy --backend-url "$BACKEND_URL"
