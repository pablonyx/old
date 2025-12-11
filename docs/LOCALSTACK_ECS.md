# LocalStack ECS Integration (with ECS Simulator)

This document describes how to run the Keystone platform's ECS mode locally using an ECS simulator, since ECS is not available in LocalStack Community edition.

## Overview

**Important Note**: ECS is only available in LocalStack Pro. For LocalStack Community edition, we've implemented an ECS simulator that mimics ECS behavior using Docker containers and Redis.

This ECS simulator allows you to:
- Test ECS-like container orchestration locally
- Develop without AWS costs or LocalStack Pro license
- Debug container issues more easily
- Test warm pool functionality locally
- Maintain the same API interface as production ECS

## Prerequisites

- Docker installed and running
- Redis installed and running
- Runner image built (`runner-v2:latest`)

## Quick Start

### 1. Start Redis (if not already running)

```bash
redis-server
```

### 2. Initialize ECS Simulator

Run the setup script to create the simulated ECS resources:
```bash
./scripts/setup-ecs-simulator.sh
```

This creates:
- Simulated ECS cluster (`keystone-cluster-local`) in Redis
- Task definition (`test-runner-local`) in Redis
- Builds runner image if needed
- Cleans up any existing simulator containers

### 3. Configure and Start the Backend

```bash
cd backend

# Load LocalStack environment
cp .env.localstack .env
# Or source it directly:
source .env.localstack

# Start the backend
uvicorn app.main:app --reload
```

### 4. Build Runner Image

LocalStack will use your local Docker images. Make sure the runner image is built:
```bash
cd runner-v2
docker build -t runner-v2:latest .
```

## Configuration

Key environment variables in `.env.localstack`:

```bash
# Enable LocalStack mode
CONTAINER_MODE=localstack

# LocalStack endpoint
LOCALSTACK_ENDPOINT=http://localhost:4566

# AWS credentials (LocalStack accepts any value)
AWS_ACCESS_KEY_ID=test
AWS_SECRET_ACCESS_KEY=test

# API host for container-to-host communication
API_PUBLIC_HOST=host.docker.internal:8000

# Skip vCPU checks (LocalStack has no limits)
SKIP_VCPU_CHECK=true
```

## How It Works

### Container Mode Detection

The platform now supports three container modes:
1. `docker` - Local Docker mode (original)
2. `ecs` - Production AWS ECS/Fargate
3. `localstack` - ECS Simulator mode (for LocalStack Community)

### ECS Simulator Architecture

When `CONTAINER_MODE=localstack`:
- ECS API calls are intercepted and handled by `container_manager_ecs_simulator.py`
- Task metadata is stored in Redis instead of AWS
- Docker containers are started with labels to track ECS metadata
- Port mappings are managed locally
- vCPU limit checks are skipped
- WebSocket URLs use `ws://` instead of `wss://`

### Data Storage

The simulator stores ECS data in Redis with these keys:
- `localstack:ecs:clusters` - Cluster information
- `localstack:ecs:task_definitions` - Task definitions
- `localstack:ecs:tasks` - Running/stopped tasks

### Network Architecture

```
[Backend API] <--ws--> [LocalStack ECS] <--docker--> [Runner Container]
     |                         |                            |
     +-------------------------+----------------------------+
                        host.docker.internal
```

## Testing

### 1. Verify LocalStack is Running
```bash
curl http://localhost:4566/_localstack/health
```

### 2. Check ECS Resources
```bash
# List clusters
aws ecs list-clusters --endpoint-url http://localhost:4566

# List task definitions
aws ecs list-task-definitions --endpoint-url http://localhost:4566

# List running tasks
aws ecs list-tasks --cluster keystone-cluster-local --endpoint-url http://localhost:4566
```

### 3. Test Runner Launch
Create a test via the API or Studio and verify:
- Container starts in LocalStack
- WebSocket connection established
- Tests execute properly

## Debugging

### View LocalStack Logs
```bash
docker logs keystone-localstack -f
```

### Common Issues

1. **Connection refused to LocalStack**
   - Ensure LocalStack is running: `docker ps | grep localstack`
   - Check LocalStack health endpoint

2. **Runner can't connect to API**
   - Verify `API_PUBLIC_HOST` is set to `host.docker.internal:8000`
   - Check Docker network connectivity

3. **Task fails to start**
   - Check runner image exists: `docker images | grep runner-v2`
   - View task logs in LocalStack logs

4. **WebSocket connection fails**
   - Ensure backend is running on port 8000
   - Check for firewall or proxy issues

### Useful Commands

```bash
# Stop all ECS tasks
aws ecs list-tasks --cluster keystone-cluster-local --endpoint-url http://localhost:4566 | \
  jq -r '.taskArns[]' | \
  xargs -I {} aws ecs stop-task --cluster keystone-cluster-local --task {} --endpoint-url http://localhost:4566

# Describe a task
aws ecs describe-tasks \
  --cluster keystone-cluster-local \
  --tasks TASK_ARN \
  --endpoint-url http://localhost:4566

# View CloudWatch logs
aws logs tail /ecs/test-runner --endpoint-url http://localhost:4566 --follow
```

## Limitations

1. **Performance**: LocalStack ECS is slower than real AWS ECS
2. **Networking**: LocalStack networking differs from AWS VPC
3. **Features**: Some advanced ECS features may not be fully supported
4. **Task Limits**: LocalStack may have different task limits than AWS

## Benefits

1. **Cost**: No AWS charges for development
2. **Speed**: Faster iteration without internet latency
3. **Debugging**: Direct access to container logs and state
4. **Isolation**: Complete local development environment

## Warm Pool Support

The warm pool functionality works with LocalStack:
- Pre-warmed containers are created as ECS tasks
- Redis tracks pool state (same as production)
- No vCPU limits to worry about

## Cleanup

To clean up LocalStack resources:
```bash
# Stop LocalStack
docker-compose -f docker-compose.localstack.yml down

# Remove LocalStack data
rm -rf /tmp/localstack

# Remove runner containers
docker ps -a | grep runner | awk '{print $1}' | xargs docker rm -f
```
