# Fix for Studio Black Frame Issue in ECS Mode

## Problem
When using ECS warm runners in Studio, the browser canvas shows a black frame and never receives frame data. This happens because:
1. The backend never sends the `start_screencast` command to warm runners
2. The runner waits indefinitely for this command
3. No frames are sent, resulting in a black canvas

## Root Cause
The screencast start logic only triggered when STEPS viewers were already connected. For warm pool runners that connect before the Studio frontend, this condition was never met.

## Solution

### 1. Backend Changes

#### `backend/app/features/worker/service_handlers.py`
- **Immediate screencast for warm runners**: When a warm runner connects in ECS mode, immediately send `start_screencast` command
- **Prevent duplicate starts**: Check Redis flag `screencast:active:{session_id}` before sending start command
- **Cleanup on disconnect**: Delete the screencast active flag when runner disconnects

### 2. Runner Changes

#### `runner-v2/core/controlClient.ts`
- **Auto-start timeout**: If no `start_screencast` received within 5 seconds in container mode, auto-start
- **Clear timeout on command**: When `start_screencast` is received, clear the auto-start timeout

### 3. Container Manager Changes

#### `backend/app/container_manager.py`
- **Post-start check**: After ECS task starts, wait 3 seconds then check if screencast is active
- **Fallback activation**: If not active, publish `start_screencast` via Redis

### 4. Frontend Changes

#### `frontend/src/features/studio/components/StudioCanvas.tsx`
- **Better timeout handling**: Dispatch `studio:frameTimeout` event instead of forcing state
- **User feedback**: Show helpful error message if no frames received

#### `frontend/src/features/studio/components/Studio.tsx`
- **Handle frame timeout**: Listen for timeout event and show error modal with recovery steps

## Testing

1. Start a new Studio session with ECS runners
2. Verify frames appear immediately (no black screen)
3. Check logs for "Sent immediate start_screencast command to warm runner"
4. Verify no duplicate screencast starts
5. Test session restart/reconnection

## Deployment

```bash
# Rebuild runner image
cd runner-v2
docker buildx build --platform linux/arm64 -t test-runner:latest .

# Push to ECR
aws ecr get-login-password --region us-west-1 | docker login --username AWS --password-stdin 157466816238.dkr.ecr.us-west-1.amazonaws.com
docker tag test-runner:latest 157466816238.dkr.ecr.us-west-1.amazonaws.com/test-runner:latest
docker push 157466816238.dkr.ecr.us-west-1.amazonaws.com/test-runner:latest

# Update task definition
aws ecs register-task-definition --cli-input-json file://ecs/test-runner-task-def.json --region us-west-1

# Clear warm pool to use new runners
make runner-pool-clear

# Deploy backend changes
ssh ec2-user@api.withkeystone.com
cd platform
git pull
docker-compose restart api
```
