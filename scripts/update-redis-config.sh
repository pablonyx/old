#!/bin/bash
set -e

REDIS_ENDPOINT="keystone-redis.fy8zqs.0001.usw2.cache.amazonaws.com"
REDIS_PORT="6379"
REDIS_URL="redis://${REDIS_ENDPOINT}:${REDIS_PORT}/0"

echo "🔄 Updating Redis configuration across the platform"
echo "================================================"
echo ""
echo "New Redis URL: ${REDIS_URL}"
echo ""

# Update .env file if it exists
if [ -f .env ]; then
    echo "📝 Updating .env file..."
    if grep -q "REDIS_URL=" .env; then
        # Use temporary file for macOS compatibility
        sed -i.bak "s|REDIS_URL=.*|REDIS_URL=${REDIS_URL}|" .env
        rm -f .env.bak
        echo "✅ Updated existing REDIS_URL in .env"
    else
        echo "REDIS_URL=${REDIS_URL}" >> .env
        echo "✅ Added REDIS_URL to .env"
    fi
fi

# Update ECS task definitions
echo ""
echo "📋 Updating ECS task definitions..."

# Update runs worker task definition
if [ -f ecs/celery-runs-worker-task-def.json ]; then
    jq --arg redis_url "$REDIS_URL" \
        '.containerDefinitions[0].environment |= map(if .name == "REDIS_URL" then .value = $redis_url else . end) +
         (if any(.name == "REDIS_URL") | not then [{name: "REDIS_URL", value: $redis_url}] else [] end)' \
        ecs/celery-runs-worker-task-def.json > ecs/celery-runs-worker-task-def.tmp.json
    mv ecs/celery-runs-worker-task-def.tmp.json ecs/celery-runs-worker-task-def.json
    echo "✅ Updated celery-runs-worker task definition"
fi

# Update suite runs worker task definition
if [ -f ecs/celery-suite-runs-worker-task-def.json ]; then
    jq --arg redis_url "$REDIS_URL" \
        '.containerDefinitions[0].environment |= map(if .name == "REDIS_URL" then .value = $redis_url else . end) +
         (if any(.name == "REDIS_URL") | not then [{name: "REDIS_URL", value: $redis_url}] else [] end)' \
        ecs/celery-suite-runs-worker-task-def.json > ecs/celery-suite-runs-worker-task-def.tmp.json
    mv ecs/celery-suite-runs-worker-task-def.tmp.json ecs/celery-suite-runs-worker-task-def.json
    echo "✅ Updated celery-suite-runs-worker task definition"
fi

# Update docker-compose files
echo ""
echo "🐳 Updating Docker Compose files..."

# Update main docker-compose.yml
if [ -f docker-compose.yml ]; then
    sed -i.bak "s|REDIS_URL=redis://redis:6379/0|REDIS_URL=${REDIS_URL}|g" docker-compose.yml
    rm -f docker-compose.yml.bak
    echo "✅ Updated docker-compose.yml"
fi

# Update workers docker-compose
if [ -f docker-compose.workers.yml ]; then
    sed -i.bak "s|REDIS_URL=redis://redis:6379/0|REDIS_URL=${REDIS_URL}|g" docker-compose.workers.yml
    rm -f docker-compose.workers.yml.bak
    echo "✅ Updated docker-compose.workers.yml"
fi

echo ""
echo "🧪 Testing Redis connection..."
if command -v redis-cli &> /dev/null; then
    if redis-cli -h ${REDIS_ENDPOINT} -p ${REDIS_PORT} ping 2>/dev/null; then
        echo "✅ Redis connection successful!"
    else
        echo "⚠️  Could not connect to Redis. Make sure your security groups are configured correctly."
    fi
else
    echo "ℹ️  redis-cli not installed. Install it to test the connection:"
    echo "   brew install redis (macOS)"
    echo "   sudo apt-get install redis-tools (Ubuntu)"
fi

echo ""
echo "📌 Next Steps:"
echo "1. Register updated ECS task definitions:"
echo "   aws ecs register-task-definition --cli-input-json file://ecs/celery-runs-worker-task-def.json"
echo "   aws ecs register-task-definition --cli-input-json file://ecs/celery-suite-runs-worker-task-def.json"
echo ""
echo "2. Update running ECS services:"
echo "   make worker-deploy"
echo ""
echo "3. Restart local services to use new Redis endpoint"
echo ""
echo "✅ Configuration update complete!"
