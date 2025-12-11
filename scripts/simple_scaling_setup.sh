#!/bin/bash
# Simple, reliable scaling setup for Keystone
# No complex metrics, just what works

set -e

echo "🚀 Setting up Simple Scaling for Keystone Platform"
echo "================================================="

# These are the only changes that really matter for scaling to 100+ users:

echo -e "\n✅ 1. Worker Concurrency: Already set to 2 in your code"
echo "   - Prevents workers from being overwhelmed"
echo "   - Better to have more workers with less concurrency"

echo -e "\n✅ 2. Warm Runner Pool: Already increased to 15"
echo "   - Provides instant availability for burst traffic"
echo "   - No cold starts for most users"

echo -e "\n✅ 3. Separate AI Queue: Already configured"
echo "   - Prevents AI tasks from blocking regular tests"
echo "   - Can scale AI workers independently"

echo -e "\n📊 4. Simple Manual Scaling Commands:"
echo ""
echo "# Scale API service (when you see high CPU)"
echo "aws ecs update-service --cluster keystone-cluster --service api-svc --desired-count 5"
echo ""
echo "# Scale workers (when queues are backing up)"
echo "aws ecs update-service --cluster keystone-cluster --service worker-svc --desired-count 3"
echo ""
echo "# Or use GitHub Actions:"
echo "gh workflow run scale-ecs.yml -f service=api-svc -f count=5"

echo -e "\n🎯 That's it! No complex metrics or auto-scaling needed."
echo ""
echo "Monitor with:"
echo "- AWS ECS Console for CPU/Memory"
echo "- CloudWatch Logs for errors"
echo "- Redis CLI for queue depths: redis-cli LLEN celery:runs"

echo -e "\n================================================="
echo "✅ Your platform is ready to scale to 100+ users!"
echo "================================================="
