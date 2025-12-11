#!/bin/bash

# Example script demonstrating CI/CD integration with Keystone
# Usage: ./ci_cd_example.sh <API_KEY> <SUITE_ID> [BASE_URL]

set -e

# Configuration
API_KEY="${1:?Error: Please provide API key as first argument}"
SUITE_ID="${2:?Error: Please provide suite ID as second argument}"
BASE_URL="${3:-https://api.keystone.dev}"
TEST_URL="${4:-https://staging.example.com}"

echo "🚀 Keystone CI/CD Integration Example"
echo "======================================"
echo "API URL: $BASE_URL"
echo "Suite ID: $SUITE_ID"
echo "Test URL: $TEST_URL"
echo ""

# Step 1: Trigger suite run
echo "1️⃣  Triggering suite run..."
TRIGGER_RESPONSE=$(curl -s -X POST \
  "${BASE_URL}/api/v1/suites/${SUITE_ID}/ci/trigger" \
  -H "X-API-Key: ${API_KEY}" \
  -H "Content-Type: application/json" \
  -d "{
    \"base_url\": \"${TEST_URL}\",
    \"ci_run_id\": \"example-run-$(date +%s)\",
    \"branch\": \"main\",
    \"commit\": \"$(git rev-parse HEAD 2>/dev/null || echo 'unknown')\"
  }")

# Check if trigger was successful
if ! echo "$TRIGGER_RESPONSE" | jq -e '.suite_run_id' > /dev/null; then
  echo "❌ Failed to trigger suite run:"
  echo "$TRIGGER_RESPONSE" | jq '.'
  exit 1
fi

SUITE_RUN_ID=$(echo "$TRIGGER_RESPONSE" | jq -r '.suite_run_id')
RUN_URL=$(echo "$TRIGGER_RESPONSE" | jq -r '.run_url')

echo "✅ Suite run triggered successfully!"
echo "   Suite Run ID: $SUITE_RUN_ID"
echo "   View results: $RUN_URL"
echo ""

# Step 2: Poll for results
echo "2️⃣  Polling for results..."
MAX_POLLS=60
POLL_INTERVAL=5
POLL_COUNT=0

while [ $POLL_COUNT -lt $MAX_POLLS ]; do
  POLL_COUNT=$((POLL_COUNT + 1))

  # Get status
  STATUS_RESPONSE=$(curl -s -X GET \
    "${BASE_URL}/api/v1/suites/ci/${SUITE_RUN_ID}/status" \
    -H "X-API-Key: ${API_KEY}")

  STATUS=$(echo "$STATUS_RESPONSE" | jq -r '.status')
  TOTAL=$(echo "$STATUS_RESPONSE" | jq -r '.total_tests')
  PASSED=$(echo "$STATUS_RESPONSE" | jq -r '.passed_tests')
  FAILED=$(echo "$STATUS_RESPONSE" | jq -r '.failed_tests')
  RUNNING=$(echo "$STATUS_RESPONSE" | jq -r '.running_tests // 0')

  # Display progress
  printf "\r   [%02d/%02d] Status: %-10s | Tests: %d total, %d passed, %d failed, %d running" \
    $POLL_COUNT $MAX_POLLS "$STATUS" "$TOTAL" "$PASSED" "$FAILED" "$RUNNING"

  # Check if complete
  if [[ "$STATUS" == "completed" ]] || [[ "$STATUS" == "failed" ]] || [[ "$STATUS" == "aborted" ]]; then
    echo "" # New line after progress
    echo ""
    echo "3️⃣  Test Results:"
    echo "=================="

    # Display individual test results
    echo "$STATUS_RESPONSE" | jq -r '.tests[] |
      "\(.test_name): \(.status) (\(.duration_ms)ms) - \(.steps_passed)/\(.steps_total) steps passed"'

    echo ""
    echo "Summary"
    echo "-------"
    echo "Final Status: $STATUS"
    echo "Total Tests: $TOTAL"
    echo "Passed: $PASSED"
    echo "Failed: $FAILED"

    if [ "$FAILED" -gt 0 ]; then
      echo ""
      echo "❌ Suite run failed! View details at: $RUN_URL"
      exit 1
    else
      echo ""
      echo "✅ All tests passed! View details at: $RUN_URL"
      exit 0
    fi
  fi

  sleep $POLL_INTERVAL
done

echo "" # New line after progress
echo "⏱️  Polling timeout reached after $((MAX_POLLS * POLL_INTERVAL)) seconds"
echo "   View status at: $RUN_URL"
exit 1
