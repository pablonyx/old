DEV_BACKEND = RUNNER_VERSION=$(RUNNER_VERSION) poetry run uvicorn backend.app.main:app --reload
DEV_FRONTEND = npm --prefix frontend run dev
DEV_CLI = node cli/dist/cli.js

# ECR and Runner helpers
ECR_ACCOUNT ?= 157466816238
AWS_REGION ?= us-west-1
ECR_REGISTRY = $(ECR_ACCOUNT).dkr.ecr.$(AWS_REGION).amazonaws.com
RUNNER_REPO = runner
RUNNER_IMAGE = $(ECR_REGISTRY)/$(RUNNER_REPO)

.PHONY: dev-backend dev-frontend dev-cli dev-backend-ecs list-fargate-tasks ecs-clusters describe-task task-summary build-runner push-runner register-runner-task runner-logs help db-up db-down api worker beat dev-all stop openapi noise cleanup-all-runners check-capacity clear-warm-pool

dev-backend:
	$(DEV_BACKEND)

dev-backend-ecs:
	ENV_FILE=.env.dev-ecs poetry run uvicorn backend.app.main:app --reload

dev-frontend:
	$(DEV_FRONTEND)

dev-cli:
	$(DEV_CLI) $@ARGS

# AWS ECS commands
ecs-clusters:
	@echo "Listing available ECS clusters..."
	@aws ecs list-clusters --query 'clusterArns[]' --output table

list-fargate-tasks:
	@echo "Listing Fargate tasks in ECS cluster..."
	@if [ -z "keystone-cluster" ]; then \
		echo "Please specify a cluster with CLUSTER=your-cluster-name"; \
		echo "Available clusters:"; \
		aws ecs list-clusters --region us-west-1 --query 'clusterArns[]' --output table; \
	else \
		echo "Tasks in cluster keystone-cluster:"; \
		TASKS=$$(aws ecs list-tasks --cluster keystone-cluster --region us-west-1 --query 'taskArns[]' --output json); \
		if [ "$$TASKS" = "null" ] || [ -z "$$TASKS" ]; then \
			echo "No running tasks found"; \
		else \
			echo "$$TASKS" | jq -r '.[] | "  - " + .'; \
		fi; \
		echo ""; \
		echo "For task details, run: make CLUSTER=keystone-cluster TASK=task-id describe-task"; \
		echo "For task summary, run: make CLUSTER=keystone-cluster task-summary"; \
	fi

describe-task:
	@if [ -z "keystone-cluster" ] || [ -z "$(TASK)" ]; then \
		echo "Please specify both CLUSTER and TASK parameters"; \
		echo "Usage: make CLUSTER=your-cluster TASK=task-id describe-task"; \
	else \
		echo "Details for task $(TASK) in cluster keystone-cluster:"; \
		aws ecs describe-tasks --cluster keystone-cluster --region us-west-1 --tasks $(TASK) --query 'tasks[0]' --output json | jq; \
	fi

task-summary:
	@if [ -z "keystone-cluster" ]; then \
		echo "Please specify a cluster with CLUSTER=your-cluster-name"; \
	else \
		echo "Task summary for cluster keystone-cluster:"; \
		TASKS=$$(aws ecs list-tasks --cluster keystone-cluster --region us-west-1 --query 'taskArns[]' --output json); \
		if [ "$$TASKS" = "null" ] || [ -z "$$TASKS" ]; then \
			echo "No running tasks found"; \
		else \
			for TASK_ARN in $$(echo $$TASKS | jq -r '.[]'); do \
				TASK_ID=$$(echo $$TASK_ARN | cut -d'/' -f3); \
				echo "Task: $$TASK_ID"; \
				aws ecs describe-tasks --cluster keystone-cluster --region us-west-1 --tasks $$TASK_ARN --query 'tasks[0]' --output json | \
				jq -r '"\tCreated: \(.createdAt) | Status: \(.lastStatus) | Task Definition: \(.taskDefinitionArn) | \(.containers[0].name): \(.containers[0].lastStatus)"'; \
				echo ""; \
			done; \
		fi; \
	fi

# Build the runner image (multi-arch) and load locally
build-runner:
	# Ensure ECR repo exists
	@aws ecr describe-repositories --repository-name $(RUNNER_REPO) --region $(AWS_REGION) >/dev/null 2>&1 || \
	  aws ecr create-repository --repository-name $(RUNNER_REPO) --region $(AWS_REGION) --image-scanning-configuration scanOnPush=true
	# Authenticate docker to ECR
	@aws ecr get-login-password --region $(AWS_REGION) | docker login --username AWS --password-stdin $(ECR_REGISTRY)
	# Build multi-arch image and push
	docker buildx build --platform linux/arm64,linux/amd64 -t $(RUNNER_IMAGE):latest --push ./runner

# Push latest local runner image (if you built without --push)
push-runner:
	# Ensure repo & auth first
	@aws ecr describe-repositories --repository-name $(RUNNER_REPO) --region $(AWS_REGION) >/dev/null 2>&1 || \
	  aws ecr create-repository --repository-name $(RUNNER_REPO) --region $(AWS_REGION) --image-scanning-configuration scanOnPush=true
	@aws ecr get-login-password --region $(AWS_REGION) | docker login --username AWS --password-stdin $(ECR_REGISTRY)
	docker push $(RUNNER_IMAGE):latest

# Register a new revision of the runner task-definition using latest image
register-runner-task:
	aws ecs register-task-definition --family runner-task \
		--cpu "4096" --memory "16384" --network-mode awsvpc \
		--requires-compatibilities FARGATE \
		--execution-role-arn arn:aws:iam::157466816238:role/ecsTaskExecutionRole \
		--task-role-arn arn:aws:iam::157466816238:role/ecsTaskExecutionRole \
		--container-definitions file://container-def.json

# Tail CloudWatch logs for the runner log group
# Note: Runner logs are in /ecs/test-runner (not /ecs/runner)
runner-logs:
	@aws logs tail /ecs/test-runner --follow --since 30s

# Enhanced runner debugging commands
.PHONY: runner-list runner-logs-recent runner-logs-error runner-describe runner-exec runner-logs-task runner-env runner-pool-status runner-pool-debug runner-task-def runner-restart-pool

# List all running runner tasks
runner-list:
	@echo "🏃 Listing all running runner tasks..."
	@aws ecs list-tasks --cluster keystone-cluster --region $(AWS_REGION) --query 'taskArns' --output json | \
		jq -r '.[] | "Task: " + (. | split("/") | .[-1])'
	@echo ""
	@echo "To get details of a specific task, run: make runner-describe TASK=<task-id>"

# Get recent runner logs (last 10 minutes)
runner-logs-recent:
	@echo "📜 Recent runner logs (last 10 minutes)..."
	@aws logs tail /ecs/test-runner --region $(AWS_REGION) --since 1m --follow

# Find error logs in runners
runner-logs-error:
	@echo "❌ Recent runner errors..."
	@aws logs filter-log-events \
		--log-group-name /ecs/test-runner \
		--region $(AWS_REGION) \
		--start-time $$(date -u -v-1H +%s)000 \
		--filter-pattern '"error" OR "ERROR" OR "exec format" OR "Failed to connect"' \
		--query 'events[*].[timestamp,message]' \
		--output text | tail -200000000

# Describe a specific runner task
runner-describe:
	@if [ -z "$(TASK)" ]; then \
		echo "Usage: make runner-describe TASK=<task-id>"; \
		echo "Get task IDs with: make runner-list"; \
	else \
		echo "📋 Looking up runner task $(TASK)..."; \
		FULL_TASK=$$(aws ecs list-tasks --cluster keystone-cluster --region $(AWS_REGION) --query "taskArns[?contains(@, '$(TASK)')]" --output json | jq -r '.[0]' | cut -d'/' -f3); \
		if [ -z "$$FULL_TASK" ] || [ "$$FULL_TASK" = "null" ]; then \
			echo "❌ Task $(TASK) not found"; \
			exit 1; \
		fi; \
		echo "Details for task $$FULL_TASK..."; \
		aws ecs describe-tasks \
			--cluster keystone-cluster \
			--tasks $$FULL_TASK \
			--region $(AWS_REGION) \
			--query 'tasks[0].{Status:lastStatus,Started:startedAt,CPU:cpu,Memory:memory,TaskDef:taskDefinitionArn,Container:containers[0].{Name:name,Status:lastStatus,Reason:reason}}' \
			--output json | jq .; \
		echo ""; \
		echo "🔍 Environment variables:"; \
		aws ecs describe-tasks \
			--cluster keystone-cluster \
			--tasks $$FULL_TASK \
			--region $(AWS_REGION) \
			--query 'tasks[0].overrides.containerOverrides[0].environment[*]' \
			--output json | jq .; \
	fi

# Exec into a specific runner task
runner-exec:
	@if [ -z "$(TASK)" ]; then \
		echo "Usage: make runner-exec TASK=<task-id>"; \
		echo "Get task IDs with: make runner-list or make runner-status-detailed"; \
	else \
		echo "🚀 Looking up runner task $(TASK)..."; \
		FULL_TASK=$$(aws ecs list-tasks --cluster keystone-cluster --region $(AWS_REGION) --query "taskArns[?contains(@, '$(TASK)')]" --output json | jq -r '.[0]' | cut -d'/' -f3); \
		if [ -z "$$FULL_TASK" ] || [ "$$FULL_TASK" = "null" ]; then \
			echo "❌ Task $(TASK) not found"; \
			exit 1; \
		fi; \
		echo "Connecting to task $$FULL_TASK..."; \
		aws ecs execute-command \
			--cluster keystone-cluster \
			--task $$FULL_TASK \
			--container runner \
			--interactive \
			--command "/bin/bash" \
			--region $(AWS_REGION); \
	fi

# Get logs for a specific runner task
runner-logs-task:
	@if [ -z "$(TASK)" ]; then \
		echo "Usage: make runner-logs-task TASK=<task-id>"; \
		echo "Get task IDs with: make runner-list or make runner-status-detailed"; \
	else \
		echo "📜 Looking up runner task $(TASK)..."; \
		FULL_TASK=$$(aws ecs list-tasks --cluster keystone-cluster --region $(AWS_REGION) --query "taskArns[?contains(@, '$(TASK)')]" --output json | jq -r '.[0]' | cut -d'/' -f3); \
		if [ -z "$$FULL_TASK" ] || [ "$$FULL_TASK" = "null" ]; then \
			echo "❌ Task $(TASK) not found"; \
			exit 1; \
		fi; \
		echo "Fetching logs for task $$FULL_TASK..."; \
		TASK_ARN=$$(aws ecs describe-tasks --cluster keystone-cluster --tasks $$FULL_TASK --region $(AWS_REGION) --query 'tasks[0].taskArn' --output text); \
		LOG_STREAM=$$(aws logs describe-log-streams \
			--log-group-name /ecs/test-runner \
			--log-stream-name-prefix ecs/runner/$$(echo $$TASK_ARN | cut -d'/' -f3) \
			--region $(AWS_REGION) \
			--query 'logStreams[0].logStreamName' \
			--output text); \
		if [ "$$LOG_STREAM" != "None" ] && [ -n "$$LOG_STREAM" ]; then \
			aws logs tail /ecs/test-runner --log-stream-names $$LOG_STREAM --follow --region $(AWS_REGION); \
		else \
			echo "❌ No log stream found for task $$FULL_TASK"; \
			echo "Task might be too new or logs not available yet."; \
		fi; \
	fi

# Get environment variables for a specific runner task
runner-env:
	@if [ -z "$(TASK)" ]; then \
		echo "Usage: make runner-env TASK=<task-id>"; \
		echo "Get task IDs with: make runner-list or make runner-status-detailed"; \
	else \
		echo "🔧 Environment variables for runner task $(TASK)..."; \
		FULL_TASK=$$(aws ecs list-tasks --cluster keystone-cluster --region $(AWS_REGION) --query "taskArns[?contains(@, '$(TASK)')]" --output json | jq -r '.[0]' | cut -d'/' -f3); \
		if [ -z "$$FULL_TASK" ] || [ "$$FULL_TASK" = "null" ]; then \
			echo "❌ Task $(TASK) not found"; \
			exit 1; \
		fi; \
		echo "Found full task ID: $$FULL_TASK"; \
		echo ""; \
		echo "Task Definition Environment Variables:"; \
		aws ecs describe-tasks \
			--cluster keystone-cluster \
			--tasks $$FULL_TASK \
			--region $(AWS_REGION) \
			--query 'tasks[0].taskDefinitionArn' \
			--output text | xargs -I {} aws ecs describe-task-definition \
			--task-definition {} \
			--region $(AWS_REGION) \
			--query 'taskDefinition.containerDefinitions[0].environment[*].[name,value]' \
			--output table; \
		echo ""; \
		echo "Task Override Environment Variables:"; \
		aws ecs describe-tasks \
			--cluster keystone-cluster \
			--tasks $$FULL_TASK \
			--region $(AWS_REGION) \
			--query 'tasks[0].overrides.containerOverrides[0].environment[*].[name,value]' \
			--output table 2>/dev/null || echo "  (none)"; \
	fi

# Check warm pool status
runner-pool-status:
	@echo "🏊 Warm pool status..."
	@ssh ec2-user@api.withkeystone.com "docker exec platform-redis-1 redis-cli eval \"local idle=redis.call('llen','warm_pool:idle'); local inuse=redis.call('scard','warm_pool:in_use'); return {idle,inuse}\" 0" | \
		awk '{print "Idle runners: " $$1 "\nIn-use runners: " $$2}'

# Run warm pool health check
runner-pool-health-check:
	@echo "🏥 Running warm pool health check..."
	@curl -s -X POST https://api.withkeystone.com/api/v1/worker/pool/health-check | jq '.' || echo "Failed - API may be down"

# Debug warm pool (show session IDs)
runner-pool-debug:
	@echo "🔍 Warm pool debug info..."
	@echo "Idle runners:"
	@ssh ec2-user@api.withkeystone.com "docker exec platform-redis-1 redis-cli lrange warm_pool:idle 0 -1" | \
		jq -r '. | fromjson | .sessionId' 2>/dev/null || echo "  (none or parse error)"
	@echo ""
	@echo "In-use runners:"
	@ssh ec2-user@api.withkeystone.com "docker exec platform-redis-1 redis-cli smembers warm_pool:in_use" | \
		jq -r '. | fromjson | .sessionId' 2>/dev/null || echo "  (none or parse error)"

# Aggressive pool cleanup (removes stale, disconnected, and excess runners)
runner-pool-cleanup:
	@echo "🧹 Running aggressive pool cleanup..."
	@curl -s -X POST https://api.withkeystone.com/api/v1/worker/pool/aggressive-cleanup | jq '.' || echo "Failed - API may be down"

# Clear the warm pool entirely
runner-pool-clear:
	@echo "💣 Clearing entire warm pool (this will stop all idle runners)..."
	@echo "This will delete all idle runners. Continue? [y/N]"
	@read -r CONFIRM; \
	if [ "$$CONFIRM" = "y" ] || [ "$$CONFIRM" = "Y" ]; then \
		ssh ec2-user@api.withkeystone.com "docker exec platform-redis-1 redis-cli del warm_pool:idle warm_pool:in_use" && \
		echo "✅ Warm pool cleared. Run 'make runner-pool-refresh' to repopulate."; \
	else \
		echo "Cancelled."; \
	fi

# Refresh the warm pool (stop all and create new ones)
runner-pool-refresh:
	@echo "🔄 Refreshing warm pool to desired size..."
	@curl -s -X POST https://api.withkeystone.com/api/v1/worker/pool/refresh | jq '.' || echo "Failed - API may be down"

# Scale warm pool to specific size
runner-pool-scale:
	@if [ -z "$(SIZE)" ]; then \
		echo "Usage: make runner-pool-scale SIZE=<number>"; \
		echo "Example: make runner-pool-scale SIZE=3"; \
		echo "Current configuration uses SIZE=1 for cost optimization"; \
	else \
		echo "📏 Scaling warm pool to $(SIZE) idle runners..."; \
		curl -s -X POST https://api.withkeystone.com/api/v1/worker/pool/scale -H "Content-Type: application/json" -d '{"size": $(SIZE)}' | jq '.' || echo "Failed - API may be down"; \
	fi

# Show current runner task definition
runner-task-def:
	@echo "📋 Current runner task definition..."
	@TASK_DEF=$$(ssh ec2-user@api.withkeystone.com "docker exec platform-redis-1 redis-cli get runner:active_task_def" 2>/dev/null); \
	if [ -z "$$TASK_DEF" ] || [ "$$TASK_DEF" = "(nil)" ]; then \
		echo "Using default: test-runner:11"; \
		TASK_DEF="test-runner:11"; \
	else \
		echo "Active: $$TASK_DEF"; \
	fi; \
	aws ecs describe-task-definition \
		--task-definition $$TASK_DEF \
		--region $(AWS_REGION) \
		--query 'taskDefinition.{Family:family,Revision:revision,CPU:cpu,Memory:memory,RuntimePlatform:runtimePlatform,Image:containerDefinitions[0].image}' \
		--output json | jq .

# Force restart the warm pool
runner-restart-pool:
	@echo "♻️  Restarting warm pool..."
	@echo "This will stop all idle runners and create new ones. Continue? [y/N]"
	@read -r CONFIRM; \
	if [ "$$CONFIRM" = "y" ] || [ "$$CONFIRM" = "Y" ]; then \
		curl -X POST https://api.withkeystone.com/api/v1/worker/pool/refresh || echo "Failed - you may need to authenticate"; \
	else \
		echo "Cancelled."; \
	fi

# SSH to EC2 and tail runner logs directly
runner-logs-live:
	@echo "📺 Live runner logs from CloudWatch..."
	ssh -t ec2-user@api.withkeystone.com "aws logs tail /ecs/test-runner --region $(AWS_REGION) --follow"

# Find runner by session ID
runner-find:
	@if [ -z "$(SESSION)" ]; then \
		echo "Usage: make runner-find SESSION=<session-id>"; \
		echo "Example: make runner-find SESSION=warm-76f8537e"; \
	else \
		echo "🔍 Searching for runner with session $(SESSION)..."; \
		aws logs filter-log-events \
			--log-group-name /ecs/test-runner \
			--region $(AWS_REGION) \
			--start-time $$(date -u -v-1H +%s)000 \
			--filter-pattern "$(SESSION)" \
			--query 'events[*].[timestamp,message]' \
			--output text | tail -20; \
	fi

# Quick runner health check
runner-health:
	@echo "🏥 Runner health check..."
	@echo "1. ECS Tasks:"
	@aws ecs list-tasks --cluster keystone-cluster --region $(AWS_REGION) --query 'length(taskArns)' --output text | \
		xargs -I {} echo "  Running tasks: {}"
	@echo ""

### ───────────── LOCAL WARM-POOL ─────────────
.PHONY: local-pool-start local-pool-clear

local-pool-start:  ## spin up N local runners and push to Redis idle list
	@echo "🏊 Starting local warm pool..."
	python3 scripts/spawn_local_runners_standalone.py --count 4

local-pool-clear:  ## purge idle & in-use lists and stop all local containers
	@echo "🧹 Clearing local warm pool..."
	python3 scripts/clear_local_pool.py
	@echo "2. Warm Pool:"
	@make runner-pool-status
	@echo ""
	@echo "3. Recent Errors (last hour):"
	@aws logs filter-log-events \
		--log-group-name /ecs/test-runner \
		--region $(AWS_REGION) \
		--start-time $$(date -u -v-1H +%s)000 \
		--filter-pattern '"exec format" || "Failed to connect" || "WebSocket error"' \
		--query 'length(events)' \
		--output text | xargs -I {} echo "  Error count: {}"
	@echo ""
	@echo "4. Task Definition:"
	@make runner-task-def | grep -E "(Family|RuntimePlatform|Image)" || echo "  Failed to get task definition"

# List runners with task definitions
runner-list-tasks:
	@chmod +x scripts/list_runners.sh
	@./scripts/list_runners.sh

# Detailed runner status with Redis pool info
runner-status-detailed:
	@python3 scripts/runner_status.py

# Redis management
redis-setup:
	@echo "🚀 Setting up ElastiCache Redis..."
	./scripts/setup-elasticache.sh

redis-update-config:
	@echo "🔄 Updating Redis configuration..."
	./scripts/update-redis-config.sh

redis-test:
	@echo "🧪 Testing Redis connection..."
	@redis-cli -h keystone-redis.vpo9py.0001.usw1.cache.amazonaws.com -p 6379 ping

# Stop and remove all containers with "runner-v2" in the name
runner-new:
	@echo "Stopping all containers with 'runner-v2' in the name or using runner-v2 images..."
	@docker ps -a | grep runner-v2 | awk '{print $$1}' | xargs -r docker stop || true
	@docker ps -a | grep runner-v2 | awk '{print $$1}' | xargs -r docker rm || true
	@# Also stop containers using runner-v2 images by image ID
	@for img in $$(docker images | grep runner-v2 | awk '{print $$3}'); do \
		docker ps -a --filter "ancestor=$$img" --format "{{.ID}}" | xargs -r docker stop || true; \
		docker ps -a --filter "ancestor=$$img" --format "{{.ID}}" | xargs -r docker rm || true; \
	done
	@echo "All runner-v2 containers stopped and removed."
	@echo "Removing all docker images with 'runner-v2' in the name..."
	@docker images | grep runner-v2 | awk '{print $$3}' | xargs -r docker rmi -f || true
	@echo "All runner-v2 images removed."
	@echo "Building runner-v2 image..."
	@cd . && docker build -f runner-v2/Dockerfile -t runner-v2:local -t runner-v2:latest .

# Runner v2 specific targets
runner-v2-build:
	@echo "🏗️  Building runner-v2 image for local development..."
	@docker buildx build --builder runner-builder --platform linux/arm64 -f runner-v2/Dockerfile -t runner-v2:latest --load .
	@echo "✅ runner-v2:latest built successfully"

runner-v2-build-arm64:
	@echo "🏗️  Building runner-v2 ARM64 image for production..."
	@./scripts/build-runner-v2.sh --platform linux/arm64
	@echo "✅ runner-v2:latest built for ARM64"

runner-v2-push:
	@echo "📤 Building and pushing runner-v2 to ECR..."
	@./scripts/build-runner-v2.sh --platform linux/arm64 --push
	@echo "✅ runner-v2 pushed to ECR"

runner-v2-test:
	@echo "🧪 Testing runner-v2 locally..."
	@docker run --rm -it \
		-e SESSION_ID=test-session \
		-e DEBUG=true \
		-e BACKEND_URL=http://host.docker.internal:8000 \
		-p 9222:9222 \
		runner-v2:latest

# Switch runner version
runner-use-v1:
	@echo "🔄 Switching to runner v1..."
	@echo "Set RUNNER_VERSION=v1 in your environment"

runner-use-v2:
	@echo "🔄 Switching to runner v2..."
	@echo "Set RUNNER_VERSION=v2 in your environment (default)"


# Get the most recent runner container and tail its logs
rl:
	@echo "Finding the most recent runner container..."
	@CONTAINER_ID=$$(docker ps -a --filter "name=runner:local" --format "{{.ID}}" | head -n 1); \
	if [ -z "$$CONTAINER_ID" ]; then \
		echo "No runner containers found. Start one with 'make runner-local'"; \
	else \
		CONTAINER_NAME=$$(docker ps -a --filter "id=$$CONTAINER_ID" --format "{{.Names}}"); \
		echo "Tailing logs for container $$CONTAINER_NAME ($$CONTAINER_ID)..."; \
		docker logs -f $$CONTAINER_ID; \
	fi

# Tail logs from all live runner-v2 containers
runner-v2-logs:
	@echo "🔍 Finding all live runner-v2 containers..."
	@CONTAINERS=$$(docker ps --filter "name=runner-v2:latest" --format "{{.Names}}" | wc -l | tr -d ' '); \
	if [ "$$CONTAINERS" = "0" ]; then \
		echo "❌ No live runner-v2 containers found"; \
		echo ""; \
		echo "To start a runner-v2 container:"; \
		echo "  make runner-v2-test"; \
	else \
		echo "📺 Tailing logs from $$CONTAINERS runner-v2 container(s)..."; \
		echo ""; \
		docker ps --filter "name=runner-v2" --format "table {{.Names}}\t{{.Status}}\t{{.Ports}}"; \
		echo ""; \
		docker ps --filter "name=runner-v2" --format "{{.Names}}" | xargs -I {} sh -c 'echo "=== Logs from {} ===" && docker logs -f --tail 50 {} &'; \
		wait; \
	fi

# Path to Python executable for your venv (change if needed)
PY?=python3.12
# Virtualenv dir
# VENV?=.venv

# Common environment variables for local dev processes
export REDIS_URL?=redis://localhost:6379/0
# export DATABASE_URL?=postgresql://postgres:postgres@localhost:5432/postgres
# export CONTAINER_MODE?=host

help:
	@echo "Available targets:"
	@echo "  make db-up        – start Postgres & Redis containers"
	@echo "  make db-down      – stop Postgres & Redis containers"
	@echo "  make api          – run FastAPI with auto-reload (uses current venv)"
	@echo "  make worker       – run Celery worker (runs queues: runs, suite-runs)"
	@echo "  make beat         – run Celery Beat scheduler"
	@echo "  make dev-all      – start db/redis + api + worker + beat in one shell (Ctrl-C to stop)"
	@echo "  make stop         – stop all background containers (db/redis)"
	@echo "  make noise        – make a delightful noise 🎵"

# Make a delightful noise
noise:
	@./scripts/make_noise.sh

# Clear warm runner pools when they get stuck after API restart
clear-warm-pool:
	@echo "🧹 Clearing warm runner pools..."
	@ssh -i ~/STD2.pem ec2-user@13.56.224.131 "docker exec keystone-api python -c \"\
	import redis; \
	redis_url = 'redis://keystone-redis.vpo9py.0001.usw1.cache.amazonaws.com:6379/0'; \
	r = redis.from_url(redis_url, decode_responses=True); \
	deleted = 0; \
	deleted += r.delete('warm_pool:idle'); \
	deleted += r.delete('warm_pool:in_use'); \
	deleted += r.delete('ecs:pool'); \
	deleted += r.delete('ecs:pool:leased'); \
	hb_count = 0; \
	for key in r.scan_iter('runner:heartbeat:warm-*'): \
	    r.delete(key); \
	    hb_count += 1; \
	mapping_count = 0; \
	for key in r.scan_iter('session_mapping:*'): \
	    value = r.get(key); \
	    if value and 'warm-' in value: \
	        r.delete(key); \
	        mapping_count += 1; \
	print(f'✅ Deleted {deleted} pool keys, {hb_count} heartbeat keys, and {mapping_count} session mappings'); \
	print('Warm pools cleared! New runners will connect shortly.'); \
	\""
	@echo "✨ Done! Try refreshing your Studio page."

# Emergency cleanup - removes ALL runners from ECS and clears Redis pools
cleanup-all-runners:
	@echo "🧹 Starting emergency runner cleanup..."
	@echo "⚠️  This will terminate ALL runners and clear all pools!"
	@echo ""
	@echo "Step 1: Stopping all ECS runner tasks..."
	@aws ecs list-tasks --cluster keystone-cluster --region us-west-1 --query 'taskArns[]' --output text | \
		xargs -n1 | \
		while read task; do \
			echo "  Stopping task: $$task"; \
			aws ecs stop-task --cluster keystone-cluster --task $$task --region us-west-1 --reason "Emergency cleanup" >/dev/null; \
		done
	@echo ""
	@echo "Step 2: Clearing Redis pools via API..."
	@curl -X POST http://13.56.224.131:8000/api/v1/worker/emergency-cleanup || echo "  (API cleanup might have failed, continuing...)"
	@echo ""
	@echo "Step 3: Waiting for ECS to release vCPUs (30 seconds)..."
	@sleep 30
	@echo ""
	@echo "✅ Cleanup complete! Background workers will now reconcile the pool."
	@echo "   Check capacity: make check-capacity"

# Check current vCPU capacity status
check-capacity:
	@echo "📊 Checking vCPU capacity status..."
	@echo ""
	@echo "ECS Running Tasks:"
	@aws ecs list-tasks --cluster keystone-cluster --region us-west-1 --query 'length(taskArns)' --output text | \
		xargs -I {} echo "  Running tasks: {}"
	@echo ""
	@echo "Task Details:"
	@aws ecs list-tasks --cluster keystone-cluster --region us-west-1 --query 'taskArns[]' --output text | \
		xargs -n1 | head -5 | \
		while read task; do \
			TASK_ID=$$(echo $$task | rev | cut -d'/' -f1 | rev); \
			echo "  - $$TASK_ID"; \
		done
	@echo "  (showing first 5 tasks)"
	@echo ""
	@echo "API Capacity Status:"
	@curl -s http://13.56.224.131:8000/api/v1/worker/capacity/status | python3 -m json.tool 2>/dev/null || \
		(curl -s http://13.56.224.131:8000/api/v1/worker/capacity/status | jq . 2>/dev/null || \
		 echo "  (Could not fetch/parse API status)")

# ---------------------------------------------------------------------------
# Infrastructure containers only
# ---------------------------------------------------------------------------
db-up:
	docker compose up -d db redis

db-down stop:
	docker compose stop db redis || true

# ---------------------------------------------------------------------------
# Local Python processes (assumes requirements installed in an activated venv)
# ---------------------------------------------------------------------------
api:
	RUNNER_VERSION=$(RUNNER_VERSION) uvicorn backend.app.main:app --reload --host 0.0.0.0 --port 8000

worker:
	@echo "🔄 Starting Celery worker and beat..."
	@echo "🐳 Checking for runner Docker image..."
	docker images | grep -q runner:latest || (echo "🔨 Building runner image..." && docker build -f runner/Dockerfile -t runner:latest .)
	@echo "🧹 Cleaning up any existing worker/beat processes..."
	pkill -f "celery -A backend.app.tasks" || true
	@echo "⏰ Starting Celery beat scheduler in background..."
	RUNNER_VERSION=$(RUNNER_VERSION) celery -A backend.app.tasks beat -l info &
	@echo "🚀 Starting Celery worker with queues: celery, runs, suite_runs, notifications, maintenance (concurrency=4)"
	RUNNER_VERSION=$(RUNNER_VERSION) celery -A backend.app.tasks worker -Q celery,runs,suite_runs,notifications,maintenance -l info --concurrency=4

# Run separate workers for better concurrency (production-like setup)
worker-separate:
	@echo "🔄 Starting separate Celery workers..."
	@echo "🐳 Checking for runner Docker image..."
	docker images | grep -q runner:latest || (echo "🔨 Building runner image..." && docker build -f runner/Dockerfile -t runner:latest .)
	@echo "🧹 Cleaning up any existing worker/beat processes..."
	pkill -f "celery -A backend.app.tasks" || true
	@echo "⏰ Starting Celery beat scheduler in background..."
	RUNNER_VERSION=$(RUNNER_VERSION) celery -A backend.app.tasks beat -l info &
	@echo "🏃 Starting runs worker in background..."
	RUNNER_VERSION=$(RUNNER_VERSION) celery -A backend.app.tasks worker -Q runs,maintenance -l info -n runs@%h --concurrency=2 &
	@echo "📦 Starting suite worker in background..."
	RUNNER_VERSION=$(RUNNER_VERSION) celery -A backend.app.tasks worker -Q suite_runs,maintenance -l info -n suite@%h --concurrency=2 &
	@echo "📧 Starting notifications worker..."
	RUNNER_VERSION=$(RUNNER_VERSION) celery -A backend.app.tasks worker -Q notifications,celery,maintenance -l info -n notif@%h --concurrency=2

# Dedicated AI swarm worker
worker-swarm:
	@echo "🐝 Starting dedicated AI swarm worker..."
	@echo "🐳 Checking for runner Docker image..."
	docker images | grep -q runner:latest || (echo "🔨 Building runner image..." && docker build -f runner/Dockerfile -t runner:latest .)
	@echo "🚀 Starting Celery worker for ai-swarm queue only"
	RUNNER_VERSION=$(RUNNER_VERSION) celery -A backend.app.tasks worker -Q ai-swarm -l info -n swarm@%h

# Local worker development with Docker
worker-docker:
	@echo "🐳 Starting Celery workers in Docker..."
	docker compose -f docker-compose.yml -f docker-compose.workers.yml up worker-runs worker-suite

worker-docker-build:
	@echo "🔨 Building worker Docker image..."
	docker build -f backend/Dockerfile.worker -t celery-worker:local .

worker-build:
	@echo "🔨 Building worker Docker image for production..."
	docker build -f backend/Dockerfile.worker -t celery-worker:latest .

worker-push:
	@echo "📤 Pushing worker image to ECR in us-west-1..."
	@aws ecr get-login-password --region us-west-1 | docker login --username AWS --password-stdin 157466816238.dkr.ecr.us-west-1.amazonaws.com
	@aws ecr describe-repositories --repository-name celery-worker --region us-west-1 >/dev/null 2>&1 || \
	  aws ecr create-repository --repository-name celery-worker --region us-west-1 --image-scanning-configuration scanOnPush=true
	docker tag celery-worker:latest 157466816238.dkr.ecr.us-west-1.amazonaws.com/celery-worker:latest
	docker push 157466816238.dkr.ecr.us-west-1.amazonaws.com/celery-worker:latest

worker-flower:
	@echo "🌸 Starting Flower monitoring UI..."
	docker compose -f docker-compose.yml -f docker-compose.workers.yml up flower

# Production worker commands
worker-setup:
	@echo "🏗️  Setting up ECS infrastructure for workers..."
	./scripts/setup-worker-infrastructure.sh

worker-deploy:
	@echo "🚀 Building and deploying workers to ECS..."
	./scripts/deploy-workers.sh

worker-services:
	@echo "📊 Creating ECS services..."
	./scripts/create-ecs-services.sh

worker-scale:
	@echo "⚡ Setting up autoscaling..."
	./scripts/setup-autoscaling.sh

worker-status:
	@echo "📈 Checking worker status..."
	@aws ecs list-services --cluster keystone-cluster --region us-west-1
	@aws ecs describe-services --cluster keystone-cluster --services celery-runs-worker celery-suite-runs-worker --region us-west-1 --query 'services[*].[serviceName,runningCount,desiredCount]' --output table

worker-logs-recent:
	@echo "📝 Getting last 100 minutes of runs worker logs..."
	@aws logs tail /ecs/celery-workers --since 1m --region us-west-1
	@aws logs tail /ecs/celery-workers --follow --region us-west-1



worker-logs-runs:
	@echo "📝 Getting last 100 minutes of runs worker logs..."
	@aws logs tail /ecs/celery-workers --since 100m --filter-pattern '"runs"' --region us-west-1

worker-logs-suite:
	@echo "📝 Tailing suite-runs worker logs..."
	@aws logs tail /ecs/celery-workers --follow --filter-pattern '"suite-runs"' --region us-west-1

worker-metrics:
	@echo "📊 Pushing queue metrics to CloudWatch..."
	@python scripts/push-queue-metrics.py

# ---------------------------------------------------------------------------
# Code Quality Tools
# ---------------------------------------------------------------------------
.PHONY: mypy mypy-strict mypy-watch mypy-report

mypy: ## Run mypy type checking on backend
	@echo "🔍 Running mypy type checking..."
	@cd backend && poetry run mypy app

mypy-strict: ## Run mypy with strict settings
	@echo "🔍 Running mypy in strict mode..."
	@cd backend && poetry run mypy app --strict

mypy-watch: ## Run mypy in watch mode (requires watchdog)
	@echo "👀 Running mypy in watch mode..."
	@cd backend && poetry run watchmedo shell-command \
		--patterns="*.py" \
		--recursive \
		--command='poetry run mypy app' \
		app

mypy-report: ## Generate HTML report of mypy errors
	@echo "📊 Generating mypy HTML report..."
	@cd backend && poetry run mypy app --html-report mypy-report
	@echo "Report generated at backend/mypy-report/index.html"

beat:
	celery -A backend.app.tasks beat -l info

# Deploy beat to production
beat-deploy:
	@echo "🚀 Deploying Celery Beat to production..."
	./scripts/deploy-beat.sh

# Check beat status in production
beat-status:
	@echo "📊 Checking Celery Beat status..."
	@aws ecs describe-services \
		--cluster keystone-cluster \
		--services celery-beat \
		--region us-west-1 \
		--query 'services[0].{Status:status,Running:runningCount,Desired:desiredCount,LastDeployment:deployments[0].updatedAt}' \
		--output table 2>/dev/null || echo "Beat service not found"

# View beat logs
beat-logs:
	@echo "📜 Tailing Celery Beat logs..."
	@aws logs tail /ecs/celery-beat --follow --region us-west-1

# ---------------------------------------------------------------------------
# One-shot target that launches everything in the current shell
# You'll usually open three tabs and run api / worker / beat separately,
# but dev-all is convenient for quick experiments.
# ---------------------------------------------------------------------------
dev-all:
	@echo "🔧 Spinning up Redis + Postgres containers …"
	docker compose up -d redis
	@echo "🚀 Launching API server (reload) …"
	( uvicorn backend.app.main:app --reload --port 8000 & )
	@echo "⚙️  Launching Celery worker …"
	( celery -A backend.app.tasks worker -Q runs,suite_runs,suite-runs,notifications,maintenance -l info & )
	@echo "⏰ Launching Celery beat scheduler …"
	( celery -A backend.app.tasks beat -l info & )
	@echo "✔  All processes started – press Ctrl-C to stop them all."
	# keep the foreground Make process alive so background jobs stay alive
	@trap : INT TERM; while sleep 3600; do :; done


OPENAPI_OUT = backend/docs/openapi.json


.PHONY: openapi


fop:
	pnpm -F keystone-frontend openapi:generate & curl -s "http://127.0.0.1:8000/openapi.json" -o backend/docs/openapi.json


runner-clean:
	docker ps -a | grep runner | awk '{print $$1}' | xargs -r docker stop
	docker ps -a | grep runner | awk '{print $$1}' | xargs -r docker rm

# Security setup
runner-auth-setup:
	@echo "🔐 Setting up runner authentication..."
	./scripts/setup-runner-auth.sh

# CI/CD commands
.PHONY: ci-deploy
ci-deploy: ## Deploy all components via GitHub Actions
	@echo "Triggering deployment via GitHub Actions..."
	gh workflow run deploy.yml

.PHONY: ci-rollback
ci-rollback: ## Rollback deployment
	@echo "Triggering rollback via GitHub Actions..."
	gh workflow run rollback.yml

.PHONY: ci-status
ci-status: ## Check deployment status
	@echo "Checking deployment status..."
	@aws ecs describe-services \
		--cluster keystone-cluster \
		--services celery-runs-worker celery-suite-runs-worker \
		--query 'services[*].{Service:serviceName,Status:status,Running:runningCount,Desired:desiredCount}' \
		--output table \
		--region us-west-1

# Local deployment commands (for emergencies)
.PHONY: deploy-api-local
deploy-api-local: ## Deploy API from local machine
	@echo "Deploying API from local machine..."
	@bash scripts/deploy_api_local.sh

.PHONY: warm-pool-status
warm-pool-status: ## Check warm pool status
	@echo "Checking warm pool status..."
	@python3 -c "import redis; r=redis.Redis(host='keystone-redis.vpo9py.0001.usw1.cache.amazonaws.com'); print(f'Idle: {r.llen(\"warm_pool:idle\")}, In-use: {r.scard(\"warm_pool:in_use\")}')"

# Run all workers including swarm
worker-all:
	@echo "🔄 Starting all Celery workers..."
	@echo "🐳 Checking for runner Docker image..."
	docker images | grep -q runner:latest || (echo "🔨 Building runner image..." && docker build -f runner/Dockerfile -t runner:latest .)
	@echo "🧹 Cleaning up any existing worker/beat processes..."
	pkill -f "celery -A backend.app.tasks" || true
	@echo "⏰ Starting Celery beat scheduler in background..."
	celery -A backend.app.tasks beat -l info &
	@echo "🚀 Starting main worker in background..."
	celery -A backend.app.tasks worker -Q celery,runs,suite_runs,suite-runs,notifications,maintenance -l info -n main@%h &
	@echo "🐝 Starting swarm worker..."
	celery -A backend.app.tasks worker -Q ai-swarm -l info -n swarm@%h
