# ECS Worker Deployment Failure Analysis

## Problem Summary
The `celery-runs-worker` service on ECS is failing to deploy and appears to be stuck in a rollback loop.

## Root Cause Analysis

### 1. **Module Import Path Change**
- The worker module has been moved from `backend.app.workers.worker` to `backend.app.tasks`
- The ECS task definition still references the old path: `celery -A backend.app.workers.worker`
- This causes the container to fail immediately on startup with a module not found error

### 2. **Environment Variable Issues**
Recent changes show missing critical environment variables:
- `CELERY_BROKER_URL` and `CELERY_RESULT_BACKEND` are set but may not match the new configuration
- `LOCAL_DEV` was recently added but might be causing issues
- Secrets are now being used instead of direct environment variables for sensitive data

### 3. **Health Check Failures**
The health check command uses the old module path:
```bash
celery -A backend.app.workers.worker inspect ping
```
This will fail immediately, causing ECS to mark the task as unhealthy.

### 4. **Resource Constraints**
- The task definition specifies 4 concurrent workers (`-c 4`) with 2GB memory
- This might be insufficient, especially with `--max-tasks-per-child 50`
- Recent fixes increased memory to 4GB but kept high concurrency

## Recommended Fixes

### Immediate Fix
1. Update the command in the ECS task definition to use the new module path
2. Fix the health check command
3. Reduce worker concurrency to match available resources

### Long-term Improvements
1. Implement proper deployment testing before pushing to production
2. Add monitoring for module import failures
3. Create a rollback mechanism that actually works
4. Ensure all environment variables are properly set in Secrets Manager

## Files Requiring Updates
- `/ecs/celery-runs-worker-task-def.json` - Update command and health check
- `.github/workflows/deploy.yml` - Update task definition generation
- Any scripts that reference the old worker module path
