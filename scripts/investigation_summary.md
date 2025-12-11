# Investigation Summary: Runner Version Mismatch

## Current State

### Runner Infrastructure
- **Warm Pool**: 6 runners active using `test-runner:57` task definition
- **Image**: `test-runner:bce2f3fdce19b7aafedbe586b0881303ca8de366`
- **Built**: Today at 10:53 AM PDT from commit `bce2f3fd` (7 commits behind main)
- **Location**: Running in us-west-1

### The Mismatch
1. **Backend** (updated June 3rd, commit `45e6e394`):
   - Sends `ENV_SETUP` command via WebSocket to configure environment
   - Expects runner to handle this command dynamically

2. **Runner** (current version):
   - Has NEVER had `ENV_SETUP` handler
   - Expects environment variables via `process.env` at container start
   - Returns `unknown_command` when receiving `ENV_SETUP`

### What's Happening
1. Worker successfully connects to runner from warm pool ✓
2. Worker sends `SESSION_ID` → Runner handles it ✓
3. Worker sends `ENV_SETUP` → Runner returns `unknown_command` ✗
4. Worker immediately aborts with `SESSION_END`
5. Connection hangs until 25-minute Celery timeout

### Timeline
- **May 31**: Last `runner:latest` image pushed
- **June 3**: Backend updated to send `ENV_SETUP`
- **June 11 10:53 AM**: Current runner image built (without ENV_SETUP support)
- **June 11 now**: Tests failing due to version mismatch

## Why This Happened
The backend was updated to use a new communication pattern (dynamic environment setup via WebSocket) but the runner code was never updated to support this. The runner image being used was built today but from code that doesn't include the necessary handler.

## Solutions Available
1. **Update runner code** to handle `ENV_SETUP` command
2. **Revert backend** to pass environment via container env vars
3. **Use hybrid approach** - support both methods

## Current Workarounds
None - all tests using the warm pool will fail until either:
- Runner is updated to handle `ENV_SETUP`
- Backend is reverted to old behavior
- A different runner image is used that predates the backend change
