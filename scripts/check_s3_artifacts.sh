#!/bin/bash
# Script to check S3 artifacts using AWS CLI
# Usage: ./check_s3_artifacts.sh <run_id>

if [ $# -eq 0 ]; then
    echo "Usage: $0 <run_id>"
    exit 1
fi

RUN_ID=$1
BUCKET="keystone-runs-prod"
PREFIX="runs/${RUN_ID}/"

echo "🔍 Checking S3 artifacts for run: ${RUN_ID}"
echo "📦 Bucket: ${BUCKET}"
echo "📂 Prefix: ${PREFIX}"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"

# Check if AWS CLI is configured
if ! aws sts get-caller-identity &>/dev/null; then
    echo "❌ AWS CLI not configured or no valid credentials"
    exit 1
fi

# List all objects with the prefix
echo "📋 Listing all objects:"
aws s3 ls "s3://${BUCKET}/${PREFIX}" --recursive --human-readable

echo -e "\n📸 Screenshot files:"
aws s3 ls "s3://${BUCKET}/${PREFIX}screenshots/" --human-readable | head -20

# Count different types of files
TOTAL_COUNT=$(aws s3 ls "s3://${BUCKET}/${PREFIX}" --recursive | wc -l)
SCREENSHOT_COUNT=$(aws s3 ls "s3://${BUCKET}/${PREFIX}screenshots/" --recursive | wc -l)
FRAME_COUNT=$(aws s3 ls "s3://${BUCKET}/${PREFIX}frames/" --recursive | wc -l)

echo -e "\n📊 Summary:"
echo "  • Total files: ${TOTAL_COUNT}"
echo "  • Screenshots: ${SCREENSHOT_COUNT}"
echo "  • Frames: ${FRAME_COUNT}"

# Check for expected files
echo -e "\n🔍 Checking expected files:"
for file in "manifest.json" "console.ndjson.gz" "network.har.gz" "rrweb.ndjson.gz" "timeline.json"; do
    if aws s3 ls "s3://${BUCKET}/${PREFIX}${file}" &>/dev/null; then
        echo "  ✅ ${file}"
    else
        echo "  ❌ ${file} - NOT FOUND"
    fi
done

# Download a sample screenshot to verify
echo -e "\n🖼️  Attempting to download a sample screenshot:"
FIRST_SCREENSHOT=$(aws s3 ls "s3://${BUCKET}/${PREFIX}screenshots/" | head -1 | awk '{print $4}')
if [ ! -z "${FIRST_SCREENSHOT}" ]; then
    echo "  Downloading: ${FIRST_SCREENSHOT}"
    aws s3 cp "s3://${BUCKET}/${PREFIX}screenshots/${FIRST_SCREENSHOT}" "/tmp/${FIRST_SCREENSHOT}"
    if [ -f "/tmp/${FIRST_SCREENSHOT}" ]; then
        echo "  ✅ Successfully downloaded to /tmp/${FIRST_SCREENSHOT}"
        file "/tmp/${FIRST_SCREENSHOT}"
        rm "/tmp/${FIRST_SCREENSHOT}"
    else
        echo "  ❌ Download failed"
    fi
else
    echo "  ❌ No screenshots found to download"
fi
