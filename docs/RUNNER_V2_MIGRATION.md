# Runner v2 Migration Guide

## Overview
This guide explains how to migrate from runner v1 to runner v2 in production.

## Changes Made

### 1. CI/CD Pipeline Updates
The `deploy.yml` workflow now supports deploying both runner versions:
- **Default**: Runner v2 is now the default
- **Environment Variable**: `RUNNER_VERSION` controls which version is deployed
- **Manual Override**: Workflow dispatch allows selecting v1 or v2

### 2. Deployment Process

#### Automatic Deployment (on push to main)
- Runner v2 will be automatically deployed
- The workflow detects changes in both `runner/` and `runner-v2/` directories

#### Manual Deployment
```bash
# Deploy runner v2 (default)
gh workflow run deploy.yml -f component=runners

# Deploy runner v1 (if needed for rollback)
gh workflow run deploy.yml -f component=runners -f runner_version=v1
```

### 3. How It Works
1. The workflow determines which Dockerfile to use based on `RUNNER_VERSION`
2. Images are tagged with:
   - `test-runner:latest` (always points to the deployed version)
   - `test-runner:${github.sha}` (unique per deployment)
   - `test-runner:v1` or `test-runner:v2` (version-specific tag)
3. The ECS task definition is updated with the new image
4. The warm pool is refreshed with the new runner version

### 4. Rollback Process
If issues occur with v2:
1. **Quick Rollback**: `gh workflow run deploy.yml -f component=runners -f runner_version=v1`
2. **Permanent Rollback**: Change `RUNNER_VERSION` default in deploy.yml back to v1

### 5. Monitoring
- Check logs: `make runner-logs-recent`
- Verify version in logs: Look for runner-v2 specific log patterns
- Task definition will include `RUNNER_VERSION` environment variable

### 6. Benefits of This Approach
- **Gradual Migration**: Can switch between versions as needed
- **Easy Rollback**: One command to revert
- **Clear Visibility**: Logs and deployments show which version is active
- **No Code Changes**: Backend automatically uses the deployed version

## Next Steps
1. This change will deploy runner v2 on the next push to main
2. Monitor logs for any issues
3. If stable after 24-48 hours, consider removing v1 support
