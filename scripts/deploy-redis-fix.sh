#!/bin/bash
# Deploy Redis connection fix to production

echo "=== Deploy Redis Connection Fix ==="
echo

# Step 1: Commit and push the changes
echo "1. Committing changes..."
cd /Users/pablo/platform

git add -A
git commit -m "Fix Redis connection exhaustion by using centralized connection pool

- Replace all redis.from_url() calls with centralized pool usage
- Use get_redis() for async connections
- Use sync_redis_client for sync connections
- Remove unnecessary connection cleanup code
- This prevents 'Too many connections' errors in production"

echo
echo "2. Pushing to remote..."
git push origin ai_new_step

echo
echo "3. Create a pull request with GitHub CLI..."
gh pr create --title "Fix Redis connection exhaustion issue" \
  --body "## Problem
The application was creating too many Redis connections by using \`redis.from_url()\` directly instead of using the centralized connection pool. This caused 'Too many connections' errors in production.

## Solution
- Replaced all \`redis.from_url()\` and \`aioredis.from_url()\` calls with centralized pool usage
- Use \`get_redis()\` for async connections
- Use \`sync_redis_client\` for sync connections
- Removed unnecessary connection cleanup code

## Files Changed
- \`backend/app/shared/ws_manager.py\` - Use pool for pub/sub
- \`backend/app/features/ai_chat/service.py\` - Use pool for chat service
- \`backend/app/features/worker/service.py\` - Use pool for worker operations
- \`backend/app/features/ai/tasks.py\` - Use pool for AI tasks
- \`backend/app/features/user_qa_swarm/executor.py\` - Use pool for swarm executor
- \`backend/app/features/worker/redis_sync.py\` - Use pool for sync operations

## Testing
- All Redis operations now use the connection pool
- Max connections properly configured in pool settings
- No more individual connection creation

## Deployment
After merging, this will need to be deployed to production via GitHub Actions." \
  --base main \
  --head ai_new_step

echo
echo "4. After PR is merged, trigger deployment..."
echo "   - Go to GitHub Actions"
echo "   - Run the 'Deploy to Production' workflow"
echo "   - Or use: gh workflow run deploy.yml"

echo
echo "5. Alternative: Direct deployment (if urgent)"
echo "   You can also deploy directly using:"
echo "   - aws ecs update-service --cluster keystone-cluster --service keystone-api --force-new-deployment --region us-west-1"
echo "   - aws ecs update-service --cluster keystone-cluster --service keystone-celery-worker --force-new-deployment --region us-west-1"
echo "   - aws ecs update-service --cluster keystone-cluster --service keystone-celery-beat --force-new-deployment --region us-west-1"
