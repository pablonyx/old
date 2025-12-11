#!/bin/bash
# Simple test script for AI assertion endpoint

# Use environment variable or default
API_KEY="${RUNNER_API_KEY:-runner-dev-test-key-12345}"
BACKEND_URL="${BACKEND_URL:-http://localhost:8000}"

echo "Testing AI Assertion Endpoint"
echo "============================"
echo "Backend: $BACKEND_URL"
echo "API Key: ${API_KEY:0:20}..."
echo ""

# Test with authentication
echo "Test 1: With valid API key"
curl -X POST "$BACKEND_URL/api/v1/ai/assert" \
  -H "X-Runner-API-Key: $API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "html": "<button class=\"btn btn-primary\">Click Me</button>",
    "assertion": "There is a primary button that says Click Me"
  }' | jq '.' 2>/dev/null || cat

echo -e "\n\nTest 2: Without API key (should fail)"
curl -X POST "$BACKEND_URL/api/v1/ai/assert" \
  -H "Content-Type: application/json" \
  -d '{
    "html": "<div>Test</div>",
    "assertion": "Test assertion"
  }' | jq '.' 2>/dev/null || cat

echo -e "\n\nDone!"
