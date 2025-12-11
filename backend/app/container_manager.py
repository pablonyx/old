import asyncio
import json
import os
import time
from typing import Any, Dict, Optional

import aiohttp

from backend.app.core import settings
from backend.app.core.category_logger import LogCategory, get_logger
from backend.app.redis_client import get_redis

logger = get_logger(__name__)

# Import heartbeat key constant
RUNNER_HEARTBEAT_KEY = "runner:heartbeat:"

# Redis client will be initialized on first use
_redis_client = None


async def _get_redis() -> Any:
    """Get or create Redis client."""
    global _redis_client
    if _redis_client is None:
        _redis_client = await get_redis()
    return _redis_client


# Only import libraries when needed
docker = None
boto3 = None


def read_aws_credentials() -> dict[str, Any]:
    """Read AWS credentials from the environment."""
    return {
        "AWS_ACCESS_KEY_ID": os.getenv("AWS_ACCESS_KEY_ID"),
        "AWS_SECRET_ACCESS_KEY": os.getenv("AWS_SECRET_ACCESS_KEY"),
        "AWS_DEFAULT_REGION": os.getenv("AWS_DEFAULT_REGION"),
    }


###############################################################################
# Public interface used by routes                                             #
###############################################################################


async def start_runner(
    session_id: str,
    env_vars: Optional[dict[str, Any]] = None,
    headless_mode: bool = True,  # Default to headless for Docker containers
    files_dir: Optional[str] = None,
) -> dict[str, Any]:
    """Start a browser runner container and return connection metadata."""

    # Validate session_id upfront
    if not session_id:
        raise ValueError("session_id is required and cannot be None or empty")

    try:
        logger.info(
            "Creating session",
            category=LogCategory.WORKER,
            session_id=session_id,
            mode="docker" if settings.CONTAINER_MODE != "ecs" else "ecs",
            reused=False,
        )

        if settings.CONTAINER_MODE != "ecs":
            logger.info(
                "Starting Docker container",
                category=LogCategory.WORKER,
                session_id=session_id,
                image="runner-v2:latest",
                environment_vars=len(env_vars) if env_vars else 0,
            )
            # Use local Docker mode by default, run in a thread to avoid blocking
            return await asyncio.to_thread(
                _start_local, session_id, env_vars, headless_mode, files_dir
            )
        else:
            # Try to get a pooled task first
            pooled_task = await _get_pooled_task()
            if pooled_task:
                logger.info(
                    "Pool lease attempt",
                    category=LogCategory.WARM_POOL,
                    session_id=session_id,
                    attempt=1,
                )
                logger.info(
                    "Pool lease success",
                    category=LogCategory.WARM_POOL,
                    session_id=session_id,
                    warm_id=pooled_task.get("warm_id", "unknown"),
                    previous_session=pooled_task.get("previous_session", "unknown"),
                )
                logger.info(
                    "Creating session",
                    category=LogCategory.WORKER,
                    session_id=session_id,
                    mode="ecs",
                    reused=True,
                )

                # Update the session mapping
                redis = await _get_redis()
                await redis.set(
                    f"ecs:task:{session_id}", pooled_task["task_arn"], ex=7200
                )

                # Get the warm runner's original session ID
                warm_session_id = await _get_warm_runner_session_id(
                    pooled_task["task_arn"]
                )

                # CRITICAL: Create session mapping for the warm runner
                if warm_session_id and warm_session_id != "pooled":
                    from backend.app.features.worker.ws_router import router

                    await router.register_session_mapping(warm_session_id, session_id)
                    logger.info(
                        "Registered session mapping",
                        category=LogCategory.WARM_POOL,
                        warm_session_id=warm_session_id,
                        session_id=session_id,
                        mapping_type="forward",
                    )

                    # CRITICAL: Also create reverse mapping for frame routing
                    # This is needed for the steps handler to find the control connection
                    reverse_key = f"session_mapping_reverse:{session_id}"
                    await redis.sadd(reverse_key, warm_session_id)
                    await redis.expire(reverse_key, 3600)  # 1 hour TTL
                    logger.info(
                        "Registered reverse mapping",
                        category=LogCategory.WARM_POOL,
                        session_id=session_id,
                        warm_session_id=warm_session_id,
                        mapping_type="reverse",
                    )

                # Log successful warm pool assignment
                logger.info(
                    "Pool runner assigned",
                    category=LogCategory.WARM_POOL,
                    warm_session_id=warm_session_id or "unknown",
                    session_id=session_id,
                    task_arn=pooled_task["task_arn"],
                )

                # Return the pooled task metadata with new session ID
                return {
                    "sessionId": session_id,
                    "task_arn": pooled_task["task_arn"],
                    "devToolsUrl": pooled_task["devToolsUrl"],
                    "reused": True,
                    "warm_runner_id": warm_session_id,  # Include the original session ID
                }

            # Check vCPU usage before attempting to start
            if await _check_vcpu_limit():
                logger.info(
                    "Capacity check",
                    category=LogCategory.WORKER,
                    current_capacity=0,
                    max_capacity=0,
                    pending_requests=1,
                    decision="cleanup_required",
                )
                # Try to clean up old tasks first
                await _cleanup_old_ecs_tasks()
                # Brief pause to allow AWS to update
                await asyncio.sleep(2)

            # Use Fargate for ECS mode
            return await _start_fargate(session_id, env_vars)
    except Exception as e:
        logger.error(
            "Failed to start runner",
            category=LogCategory.WORKER,
            error=str(e),
            session_id=session_id,
            mode=settings.CONTAINER_MODE,
        )
        # Re-raise the error
        raise RuntimeError(f"Failed to start runner: {e}") from e


async def stop_runner(meta: dict[str, Any]) -> None:
    """Stop a runner container without blocking the event loop."""
    mode = settings.CONTAINER_MODE
    session_id = meta.get("sessionId", "unknown")

    if mode == "docker":
        logger.info(
            "Docker container stopped",
            category=LogCategory.WORKER,
            session_id=session_id,
            container_id=meta["container_id"],
        )
        await asyncio.to_thread(_stop_local, meta["container_id"])
    else:
        # For ECS, try to pool the task instead of stopping immediately
        if settings.ENABLE_TASK_POOLING and "devToolsUrl" in meta:
            logger.info(
                "Starting pool return",
                category=LogCategory.WARM_POOL,
                session_id=session_id,
                task_arn=meta["task_arn"],
            )
            await _add_to_task_pool(meta["task_arn"], meta["devToolsUrl"])
        else:
            logger.info(
                "ECS task stopped",
                category=LogCategory.WORKER,
                session_id=session_id,
                task_arn=meta["task_arn"],
                reason="manual_stop",
                duration=0,
            )
            await asyncio.to_thread(_stop_fargate, meta["task_arn"])


async def get_ecs_task_status() -> dict[str, Any]:
    """Get current ECS task status and vCPU usage."""
    try:
        cluster = settings.CLUSTER
        if not cluster:
            return {"error": "ECS cluster not configured"}

        vcpu_info = await check_vcpu_availability(cluster)

        # Get detailed task information
        ecs_client = _boto3_client("ecs")
        response = ecs_client.list_tasks(cluster=cluster, desiredStatus="RUNNING")

        tasks_info = []
        if response.get("taskArns"):
            tasks = ecs_client.describe_tasks(
                cluster=cluster, tasks=response["taskArns"]
            )

            current_time = time.time()
            for task in tasks.get("tasks", []):
                # Extract session ID
                session_id = None
                for container in task.get("containers", []):
                    for env in container.get("environment", []):
                        if env.get("name") == "SESSION_ID":
                            session_id = env.get("value")
                            break
                    if session_id:
                        break

                started_at = task.get("startedAt")
                age_hours = 0
                if started_at:
                    age_hours = (current_time - started_at.timestamp()) / 3600

                tasks_info.append(
                    {
                        "task_arn": task["taskArn"],
                        "session_id": session_id or "unknown",
                        "status": task["lastStatus"],
                        "cpu": int(task.get("cpu", "0")),
                        "memory": int(task.get("memory", "0")),
                        "age_hours": round(age_hours, 2),
                        "task_definition": task.get("taskDefinitionArn", "").split("/")[
                            -1
                        ],
                    }
                )

        return {
            "cluster": cluster,
            "vcpu_usage": vcpu_info,
            "tasks": sorted(tasks_info, key=lambda x: x["age_hours"], reverse=True),
        }

    except Exception as e:
        logger.error(
            "Error getting ECS task status", category=LogCategory.WORKER, error=str(e)
        )
        return {"error": str(e)}


async def cleanup_ecs_tasks(
    force: bool = False, max_age_hours: float = 2.0
) -> dict[str, Any]:
    """Manually trigger ECS task cleanup."""
    try:
        if not force and max_age_hours < 0.5:
            return {"error": "max_age_hours must be at least 0.5 unless force=True"}

        cleaned = await _cleanup_old_ecs_tasks_with_retry()

        # Get updated status
        status = await get_ecs_task_status()

        return {"cleaned_tasks": cleaned, "current_status": status}

    except Exception as e:
        logger.error(
            "Error during manual cleanup", category=LogCategory.WORKER, error=str(e)
        )
        return {"error": str(e)}


###############################################################################
# Docker path                                                                 #
###############################################################################


def _docker_client() -> Any:
    """Get the Docker client lazily, only when actually needed"""
    global docker
    if docker is None:
        import docker as docker_module

        docker = docker_module
    return docker.from_env()


def _start_local(
    session_id: str,
    env_vars: Optional[dict[str, Any]] = None,
    headless_mode: bool = True,  # Default to headless for Docker containers
    files_dir: Optional[str] = None,
) -> dict[str, Any]:
    # Base environment variables
    environment = {
        "SESSION_ID": session_id,
        "DEBUG": "true",
        # Runner v2 uses HEADLESS env var
        "HEADLESS": str(headless_mode).lower(),
        # S3 configuration for artifact upload
        "S3_BUCKET": settings.S3_BUCKET,
        "AWS_REGION": settings.AWS_REGION or "us-west-1",
        "CONTAINER": "true",  # Mark as container environment
        # Add Runner API authentication
        "RUNNER_API_KEY": settings.RUNNER_API_KEY,
    }

    # Pass-through host AWS credentials if they exist; don't hard-code
    aws_creds = read_aws_credentials()
    for k, v in aws_creds.items():
        if v:
            environment[k] = v

    # Debug log what credentials we're setting
    logger.info(
        "Setting AWS credentials for container",
        category=LogCategory.WORKER,
        session_id=session_id,
        access_key_set=bool(aws_creds.get("AWS_ACCESS_KEY_ID")),
        secret_key_set=bool(aws_creds.get("AWS_SECRET_ACCESS_KEY")),
        region=aws_creds.get("AWS_DEFAULT_REGION"),
    )

    # Add custom environment variables if provided
    if env_vars:
        # Log before merge
        logger.info(
            "Before environment merge",
            category=LogCategory.WORKER,
            control_ws=environment.get("CONTROL_WS", "NOT SET"),
        )
        environment.update(env_vars)
        # Log after merge
        logger.info(
            "After environment merge",
            category=LogCategory.WORKER,
            control_ws=environment.get("CONTROL_WS", "NOT SET"),
        )

    # CRITICAL: Set/override Docker-specific values AFTER merge to ensure they're correct
    # These values MUST be set for Docker containers to work properly
    environment["BACKEND_URL"] = "http://host.docker.internal:8000"
    environment[
        "CONTROL_WS"
    ] = f"ws://host.docker.internal:8000/api/v1/ws/control/{session_id}"

    # Debug: Log critical values to verify they're set correctly
    logger.info(
        "Critical Docker container values",
        category=LogCategory.WORKER,
        session_id=session_id,
        control_ws=environment.get("CONTROL_WS"),
        backend_url=environment.get("BACKEND_URL"),
    )

    # Debug: Log ALL environment variables being passed to container
    logger.info(
        "Full container environment",
        category=LogCategory.WORKER,
        session_id=session_id,
        environment={
            k: v if "SECRET" not in k.upper() and "KEY" not in k.upper() else "***"
            for k, v in environment.items()
        },
    )

    # Set up volume mounts
    volumes = {}

    # Mount AWS credentials
    aws_credentials_dir = os.path.expanduser("~/.aws")
    if os.path.exists(aws_credentials_dir):
        volumes[aws_credentials_dir] = {"bind": "/root/.aws", "mode": "ro"}

    # Mount test files directory if provided
    if files_dir and os.path.exists(files_dir):
        volumes[files_dir] = {"bind": "/test-files", "mode": "ro"}
        logger.info(
            "Mounting test files",
            category=LogCategory.WORKER,
            source_dir=files_dir,
            target_dir="/test-files",
        )
        # Also set FILES_DIR environment variable for the runner
        environment["FILES_DIR"] = "/test-files"

    # Use environment-based runner version switching
    runner_image = "runner-v2:latest"

    logger.info(
        "Using runner image",
        category=LogCategory.WORKER,
        image=runner_image,
        runner_version=settings.RUNNER_VERSION,
    )

    container = _docker_client().containers.run(
        image=runner_image,
        detach=True,
        stdin_open=True,
        tty=False,
        # platform="linux/amd64",
        ports={"8080/tcp": 0},  # runner-v2 uses HTTP server on port 8080
        environment=environment,
        volumes=volumes,
    )

    container.reload()
    host_port = container.attrs["NetworkSettings"]["Ports"]["8080/tcp"][0]["HostPort"]

    logger.info(
        "Docker container running",
        category=LogCategory.WORKER,
        session_id=session_id,
        container_id=container.id,
        host_port=host_port,
    )

    return {
        "sessionId": session_id,
        "container_id": container.id,
        "devToolsUrl": f"ws://localhost:{host_port}/control",  # WebSocket control endpoint
    }


def _stop_local(container_id: str) -> None:
    try:
        client = _docker_client()
        client.containers.get(container_id).remove(force=True)
    except Exception:
        pass


###############################################################################
# Fargate path                                                                #
###############################################################################


def _boto3_client(service_name: str) -> Any:
    """Get boto3 client lazily, only when needed"""
    global boto3
    if boto3 is None:
        import boto3 as boto3_module

        boto3 = boto3_module

    # Validate AWS region
    region = settings.AWS_ECS_REGION
    if not region:
        raise ValueError("AWS_REGION environment variable must be set for ECS mode")

    return boto3.client(service_name, region_name=region)


async def check_vcpu_availability(cluster: str) -> dict[str, Any]:
    """Check current vCPU usage and availability"""
    try:
        ecs_client = _boto3_client("ecs")

        # List all running tasks
        running_tasks = ecs_client.list_tasks(cluster=cluster, desiredStatus="RUNNING")

        total_vcpus = 0.0
        task_count = 0

        if running_tasks.get("taskArns"):
            # Get details of all running tasks
            task_details = ecs_client.describe_tasks(
                cluster=cluster, tasks=running_tasks["taskArns"]
            )

            for task in task_details.get("tasks", []):
                cpu = int(task.get("cpu", "0"))
                # Convert CPU units to vCPUs (1024 units = 1 vCPU)
                vcpus = cpu / 1024.0
                total_vcpus += vcpus
                task_count += 1

        # Try to get the service quota
        try:
            quotas_client = _boto3_client("service-quotas")
            quota_response = quotas_client.get_service_quota(
                ServiceCode="fargate",
                QuotaCode="L-3032A538",  # Fargate On-Demand vCPU quota
            )
            vcpu_limit = quota_response["Quota"]["Value"]
        except Exception:
            # Default Fargate limit if we can't retrieve it
            vcpu_limit = 6.0  # Default is often 6 vCPUs for new accounts

        return {
            "running_tasks": task_count,
            "total_vcpus_used": total_vcpus,
            "vcpu_limit": vcpu_limit,
            "vcpus_available": vcpu_limit - total_vcpus,
            "usage_percent": (total_vcpus / vcpu_limit * 100)
            if vcpu_limit > 0
            else 100,
        }
    except Exception as e:
        logger.warning(
            "Failed to check vCPU availability",
            category=LogCategory.WORKER,
            error=str(e),
        )
        # Return conservative estimates to prevent launching when uncertain
        return {
            "running_tasks": 0,
            "total_vcpus_used": 6.0,  # Assume full usage when we can't check
            "vcpu_limit": 6.0,  # Default limit
            "vcpus_available": 0,  # No availability when uncertain
            "usage_percent": 100,  # Assume full usage
            "error": str(e),
        }


async def _start_fargate(
    session_id: str, env_vars: Optional[dict[str, Any]] = None
) -> dict[str, Any]:
    # Validate session_id is not None
    if not session_id:
        raise ValueError("session_id cannot be None or empty")

    # Validate required environment variables
    missing_vars = [
        var
        for var in [settings.CLUSTER, settings.FARGATE_SUBNET, settings.FARGATE_SG]
        if not var
    ]
    if missing_vars:
        raise ValueError(
            "Missing required environment variables: CLUSTER, FARGATE_SUBNET, or FARGATE_SG"
        )

    # Check vCPU availability before attempting to start
    vcpu_info = await check_vcpu_availability(settings.CLUSTER)

    logger.info(
        "ECS vCPU check",
        category=LogCategory.WORKER,
        vcpus_used=vcpu_info["total_vcpus_used"],
        vcpu_limit=vcpu_info["vcpu_limit"],
        vcpus_available=vcpu_info["vcpus_available"],
        running_tasks=vcpu_info["running_tasks"],
    )

    logger.info(
        "Starting ECS task",
        category=LogCategory.WORKER,
        session_id=session_id,
        cluster=settings.CLUSTER,
        task_def=settings.RUNNER_TASK_DEF,
        vcpus_used=vcpu_info["total_vcpus_used"],
        vcpu_limit=vcpu_info["vcpu_limit"],
    )

    # If we're at or over capacity, try to clean up old tasks
    if vcpu_info["vcpus_available"] < 0.5:  # Need at least 0.5 vCPU (512 CPU units)
        logger.warning(
            "ECS vCPU limit reached",
            category=LogCategory.WORKER,
            session_id=session_id,
            vcpus_used=vcpu_info["total_vcpus_used"],
            vcpu_limit=vcpu_info["vcpu_limit"],
            attempted_cleanup=True,
        )

        cleaned = await _cleanup_old_ecs_tasks_with_retry()
        if cleaned > 0:
            logger.info(
                "ECS task cleanup performed",
                category=LogCategory.WORKER,
                session_id=session_id,
                cleaned_tasks=cleaned,
                reason="vcpu_limit",
            )
            await asyncio.sleep(3)  # Give AWS time to release resources

            # Re-check availability
            vcpu_info = await check_vcpu_availability(settings.CLUSTER)
            if vcpu_info["vcpus_available"] < 0.5:
                logger.warning(
                    "ECS vCPU limit still reached after cleanup",
                    category=LogCategory.WORKER,
                    session_id=session_id,
                    vcpus_used=vcpu_info["total_vcpus_used"],
                    vcpu_limit=vcpu_info["vcpu_limit"],
                    attempted_cleanup=False,
                )
                raise RuntimeError(
                    f"AWS vCPU Limit: {vcpu_info['total_vcpus_used']:.1f}/{vcpu_info['vcpu_limit']} vCPUs in use. "
                    f"Unable to start new task. Please stop unused tasks or request a quota increase."
                )

    # Get the API_PUBLIC_HOST for WebSocket connection
    api_host = settings.API_PUBLIC_HOST
    if not api_host:
        raise ValueError(
            "API_PUBLIC_HOST must be set for ECS mode - this is the public hostname or IP for WebSocket connections"
        )

    # TEMPORARY FIX: If API_PUBLIC_HOST is still localhost, use the known production host
    if "localhost" in api_host and not settings.LOCAL_DEV:
        api_host = "api.withkeystone.com"  # Temporary hardcoded fix

    # Construct the WebSocket URL
    control_ws_url = f"wss://{api_host}/api/v1/ws/control/{session_id}"

    # Initialize boto3 clients
    ecs_client = _boto3_client("ecs")

    # Get configuration from environment variables
    cluster = settings.CLUSTER

    # Get task definition from Redis (dynamic) or fall back to environment variable
    redis = await _get_redis()
    task_def_bytes = await redis.get("runner:active_task_def")
    task_def = task_def_bytes if task_def_bytes else settings.RUNNER_TASK_DEF

    subnet = settings.FARGATE_SUBNET
    sec_grp = settings.FARGATE_SG

    # Prepare container environment variables
    container_env = [
        {"name": "SESSION_ID", "value": session_id},
        {
            "name": "CONTROL_WS",
            "value": control_ws_url,
        },
        {"name": "DEBUG", "value": "false"},
        {"name": "RUNNER_API_KEY", "value": settings.RUNNER_API_KEY},
    ]

    # Add custom environment variables if provided
    if env_vars:
        for name, value in env_vars.items():
            container_env.append({"name": name, "value": value})

    # Launch the task with retry logic
    max_retries = 3
    retry_delay = 5

    for attempt in range(max_retries):
        try:
            resp = ecs_client.run_task(
                cluster=cluster,
                taskDefinition=task_def,
                launchType="FARGATE",
                networkConfiguration={
                    "awsvpcConfiguration": {
                        "subnets": [subnet],
                        "securityGroups": [sec_grp],
                        "assignPublicIp": "DISABLED",  # Use NAT Gateway for consistent IP
                    }
                },
                overrides={
                    "containerOverrides": [
                        {
                            "name": "runner",
                            "environment": container_env,
                        }
                    ]
                },
                platformVersion="LATEST",
            )

            # If successful, break out of retry loop
            if resp.get("tasks") and len(resp["tasks"]) > 0:
                break

            # Check if it's a vCPU limit error
            failures = resp.get("failures", [])
            is_vcpu_error = any(
                "vCPU" in f.get("reason", "") or "limit" in f.get("reason", "").lower()
                for f in failures
            )

            if is_vcpu_error and attempt < max_retries - 1:
                logger.warning(
                    f"vCPU limit hit on attempt {attempt + 1}, cleaning up and retrying..."
                )
                cleaned = await _cleanup_old_ecs_tasks_with_retry()
                if cleaned > 0:
                    logger.info(f"Cleaned {cleaned} tasks, waiting before retry...")
                    await asyncio.sleep(retry_delay)
                else:
                    # No tasks to clean, don't retry
                    break
            else:
                # Not a vCPU error or last attempt, don't retry
                break

        except Exception as e:
            if attempt < max_retries - 1:
                logger.error(
                    "ECS task launch attempt failed",
                    category=LogCategory.WORKER,
                    error=str(e),
                    session_id=session_id,
                    retry_attempt=attempt + 1,
                    max_retries=max_retries,
                )
                await asyncio.sleep(retry_delay)
            else:
                logger.error(
                    "ECS task failed after all retries",
                    category=LogCategory.WORKER,
                    session_id=session_id,
                    error=str(e),
                    max_retries=max_retries,
                )
                raise

    # Check if task was successfully created
    if not resp.get("tasks") or len(resp["tasks"]) == 0:
        # Check for failures in the response
        failures = resp.get("failures", [])
        if failures:
            failure_reasons = []
            is_vcpu_limit_error = False
            for failure in failures:
                reason = failure.get("reason", "Unknown reason")
                arn = failure.get("arn", "Unknown ARN")
                detail = failure.get("detail", "")
                failure_reasons.append(f"{arn}: {reason} {detail}".strip())

                # Check if this is a vCPU limit error
                if "vCPU" in reason or "limit" in reason.lower():
                    is_vcpu_limit_error = True

            error_msg = (
                f"Failed to start ECS task. Failures: {'; '.join(failure_reasons)}"
            )

            # If it's a vCPU limit error, add helpful information
            if is_vcpu_limit_error:
                error_msg = f"AWS vCPU Limit Reached: {error_msg}"

                # Log to monitoring system if available
                logger.error(
                    f"vCPU limit reached for session {session_id}: {error_msg}"
                )
        else:
            error_msg = "Failed to start ECS task: No tasks created and no failure information provided"

        raise RuntimeError(error_msg)

    task_arn = resp["tasks"][0]["taskArn"]
    await _wait_running(str(task_arn), str(cluster))
    try:
        ip = await _get_public_ip(str(task_arn), str(cluster))
    except Exception as e:
        logger.error(
            "Failed to get public IP for ECS task",
            category=LogCategory.WORKER,
            session_id=session_id,
            error=str(e),
            task_arn=task_arn,
        )
        raise
    scheme = settings.DEVTOOLS_SCHEME
    devtools_url = f"{scheme}://{ip}:9222/json/version"

    logger.info(
        "ECS task running",
        category=LogCategory.WORKER,
        session_id=session_id,
        task_arn=task_arn,
        ip=ip,
    )

    # Store task info in Redis for potential cleanup
    await redis.set(f"ecs:task:{session_id}", task_arn, ex=7200)  # 2 hour expiry

    # Schedule a delayed check to ensure screencast starts
    async def ensure_screencast() -> None:
        await asyncio.sleep(3)  # Wait 3 seconds for runner to connect

        # Check if screencast is active
        redis = await _get_redis()
        screencast_active = await redis.get(f"screencast:active:{session_id}")
        if not screencast_active:
            # Publish start_screencast command via Redis
            # IMPORTANT: Wrap the message in "raw" field for proper router handling
            message = {
                "type": "start_screencast",
                "id": f"ensure-screencast-{session_id}",
                "params": {"quality": 80, "everyNthFrame": 1, "format": "webp"},
            }
            await redis.publish(
                f"ws:router:{session_id}",
                json.dumps({"raw": json.dumps(message)}),
            )

    # Don't wait for this task
    asyncio.create_task(ensure_screencast())

    # Publish burst event to trigger pool scaling
    await redis.publish("runner:burst_needed", json.dumps({"delta": 1}))
    logger.info(
        "Published burst event after cold start",
        category=LogCategory.WARM_POOL,
        session_id=session_id,
        task_arn=task_arn[:12],
    )

    return {
        "sessionId": session_id,
        "task_arn": task_arn,
        "devToolsUrl": devtools_url,
    }


def _stop_fargate(task_arn: str) -> None:
    try:
        # Get required environment variable
        cluster = settings.CLUSTER
        if not cluster:
            return

        # Initialize ECS client and stop the task
        ecs_client = _boto3_client("ecs")
        ecs_client.stop_task(cluster=cluster, task=task_arn, reason="Session ended")
    except Exception:
        pass


async def _get_warm_runner_session_id(task_arn: str) -> str:
    """Get the warm runner's WebSocket session ID from task ARN.

    When warm pool runners start, they generate a session ID like 'warm-{uuid}'
    and connect to the WebSocket. We need to find this session ID to communicate.

    For now, we'll use a predictable pattern based on the task ARN.
    In the future, we should store the mapping when the runner connects.
    """
    # Extract the task ID from the ARN (last part after /)
    # Example: arn:aws:ecs:us-west-1:157466816238:task/keystone-cluster/f72cd0e934ea4594b38d12dea8139fa9
    #          -> f72cd0e934ea4594b38d12dea8139fa9
    task_id = task_arn.split("/")[-1]

    # First, check if we have a stored mapping in Redis
    redis = await _get_redis()
    stored_session_id = await redis.get(f"ecs:task:session:{task_id}")
    if stored_session_id:
        logger.info(
            f"[POOL] Found stored session ID for task {task_id[:12]}: {stored_session_id}"
        )
        return (
            stored_session_id.decode()
            if isinstance(stored_session_id, bytes)
            else stored_session_id
        )

    # Otherwise, use the predictable pattern
    # This matches what the runner generates when RUNNER_MODE=pool
    warm_id = f"warm-{task_id}"
    logger.info(
        f"[POOL] Using predictable session ID for task {task_id[:12]}: {warm_id}"
    )
    return warm_id


async def _get_pooled_task() -> Optional[dict[str, Any]]:
    """Try to get a reusable task from the pool via centralized service."""
    try:
        from backend.app.features.worker.pool_service import lease as pool_lease

        meta = await pool_lease()
        if not meta:
            logger.warning("[POOL] No idle tasks available in warm pool")
            return None

        task_arn = meta.get("taskArn") or meta.get("task_arn")
        devtools_url = meta.get("devToolsUrl") or meta.get("devtools_url", "")

        # Resolve the warm runner session id
        warm_id = await _get_warm_runner_session_id(task_arn)

        logger.info(
            "Pool lease success",
            category=LogCategory.WARM_POOL,
            session_id=warm_id or "unknown",
            task_arn=task_arn[:50] if task_arn else "unknown",
        )

        return {
            "task_arn": task_arn,
            "devToolsUrl": devtools_url,
            "warm_id": warm_id,
            "previous_session": meta.get("sessionId", "pooled"),
        }
    except Exception as e:
        logger.error(
            "Error getting pooled task", category=LogCategory.WARM_POOL, error=str(e)
        )
        return None


async def _add_to_task_pool(task_arn: str, devtools_url: str) -> None:
    """Add a task to the reuse pool instead of stopping it."""
    try:
        # Use centralized pool service to return task to pool
        from backend.app.features.worker.pool_service import (
            release_by_task_arn as pool_release_by_arn,
        )

        released = await pool_release_by_arn(task_arn)
        logger.info(
            "Pool return success",
            category=LogCategory.WARM_POOL,
            task_arn=task_arn[:12],
            released=released,
        )

    except Exception as e:
        logger.error(
            "Pool return failed",
            category=LogCategory.WARM_POOL,
            session_id="unknown",
            error=str(e),
        )


async def _wait_running(task_arn: str, cluster: str) -> None:
    ecs_client = _boto3_client("ecs")
    attempts = 0
    while True:
        attempts += 1
        d = ecs_client.describe_tasks(cluster=cluster, tasks=[task_arn])
        status = d["tasks"][0]["lastStatus"]
        if status == "RUNNING":
            return
        if status == "STOPPED":
            reason = d["tasks"][0].get("stoppedReason", "Unknown reason")
            exit_code = None
            for c in d["tasks"][0].get("containers", []):
                if c.get("exitCode") is not None:
                    exit_code = c.get("exitCode")
                    break
            error_msg = f"Task stopped with reason: {reason}"
            if exit_code is not None:
                error_msg += f", exit code: {exit_code}"
            raise RuntimeError(error_msg)
        await asyncio.sleep(1)


async def _get_public_ip(task_arn: str, cluster: str) -> str:
    """Get the public IP of the Fargate task asynchronously."""
    # Run the potentially blocking boto3 operations in a thread
    return await asyncio.to_thread(_get_public_ip_sync, task_arn, cluster)


def _get_public_ip_sync(task_arn: str, cluster: str) -> str:
    """Synchronous implementation of getting the public IP."""
    ecs_client = _boto3_client("ecs")
    ec2_client = _boto3_client("ec2")

    # Get the network interface ID from the task attachments
    d = ecs_client.describe_tasks(cluster=cluster, tasks=[task_arn])
    eni_id = None
    for a in d["tasks"][0]["attachments"]:
        if a.get("type") == "ElasticNetworkInterface":
            for detail in a.get("details", []):
                if detail.get("name") == "networkInterfaceId":
                    eni_id = detail.get("value")
                    break
        if eni_id:
            break
    if not eni_id:
        raise RuntimeError("Could not determine ENI id from task attachments")

    # Retrieve the public IP associated with the ENI (if any)
    ni = ec2_client.describe_network_interfaces(NetworkInterfaceIds=[eni_id])
    network_interface = ni["NetworkInterfaces"][0]

    # Check if there's an Association (public IP)
    if "Association" in network_interface:
        public_ip = network_interface["Association"].get("PublicIp")
        if public_ip:
            return str(public_ip)

    # If no public IP, return the private IP (for NAT Gateway scenarios)
    private_ip = network_interface.get("PrivateIpAddress")
    if private_ip:
        return str(private_ip)

    raise RuntimeError("Could not determine any IP address from network interface")


async def _check_vcpu_limit() -> bool:
    """Check if we're approaching the vCPU limit. Returns True if cleanup needed."""
    try:
        ecs_client = _boto3_client("ecs")
        cluster = settings.CLUSTER

        # Get all running tasks
        response = ecs_client.list_tasks(cluster=cluster, desiredStatus="RUNNING")

        task_arns = response.get("taskArns", [])
        if not task_arns:
            return False

        # Get task details to calculate vCPU usage
        tasks = ecs_client.describe_tasks(cluster=cluster, tasks=task_arns)

        total_cpu_units = 0
        for task in tasks.get("tasks", []):
            cpu = int(task.get("cpu", "0"))
            total_cpu_units += cpu

        # Convert CPU units to vCPUs (1 vCPU = 1024 CPU units)
        total_vcpus = total_cpu_units / 1024.0

        # Check if we're above 80% of typical limit (6 vCPUs for new accounts)
        if total_vcpus >= 4.8:
            logger.info(
                "Capacity check - cleanup needed",
                category=LogCategory.WORKER,
                current_capacity=len(task_arns),
                max_capacity=12,
                pending_requests=0,
                decision=f"cleanup_needed (using {total_vcpus:.1f}/6.0 vCPUs)",
            )
            return True

        return False
    except Exception as e:
        logger.error(
            "Error checking vCPU limit", category=LogCategory.WORKER, error=str(e)
        )
        return False


async def _cleanup_old_ecs_tasks() -> int:
    """Clean up old ECS tasks to free vCPUs. Returns number of tasks stopped."""
    stopped_count = 0
    try:
        ecs_client = _boto3_client("ecs")
        cluster = settings.CLUSTER
        redis = await _get_redis()

        # Find all running tasks (not just test-runner family)
        response = ecs_client.list_tasks(cluster=cluster, desiredStatus="RUNNING")

        task_arns = response.get("taskArns", [])
        if not task_arns:
            logger.info(
                "ECS task cleanup - no running tasks",
                category=LogCategory.WORKER,
                tasks_found=0,
                reason="no_running_tasks",
            )
            return 0

        # Get task details
        tasks = ecs_client.describe_tasks(cluster=cluster, tasks=task_arns)

        current_time = time.time()
        tasks_to_stop = []

        for task in tasks.get("tasks", []):
            task_arn = task["taskArn"]

            # Check if this is a runner task
            task_def_arn = task.get("taskDefinitionArn", "")
            if "test-runner" not in task_def_arn:
                continue

            # Check if task has an associated session in Redis
            session_id = None
            for container in task.get("containers", []):
                for env in container.get("environment", []):
                    if env.get("name") == "SESSION_ID":
                        session_id = env.get("value")
                        break
                if session_id:
                    break

            # Initialize session_exists to False before checking
            session_exists = False

            # If we have a session ID, check if it's still active
            if session_id:
                session_key = f"ecs:task:{session_id}"
                session_exists = await redis.exists(session_key)
                if session_exists:
                    # Session is still active, skip this task
                    continue

            # Check task age
            started_at = task.get("startedAt")
            if started_at:
                task_age_seconds = current_time - started_at.timestamp()

                # More aggressive cleanup for tasks without active sessions
                if not session_exists:
                    # If no active session, clean up after 10 minutes
                    if task_age_seconds > 600:  # 10 minutes
                        tasks_to_stop.append(
                            {
                                "arn": task_arn,
                                "age_hours": task_age_seconds / 3600,
                                "session_id": session_id or "unknown",
                                "reason": "No active session",
                            }
                        )
                # Check heartbeat for tasks with sessions
                elif session_id:
                    heartbeat_key = f"{RUNNER_HEARTBEAT_KEY}{session_id}"
                    heartbeat = await redis.get(heartbeat_key)

                    if heartbeat:
                        try:
                            last_heartbeat = float(heartbeat)
                            heartbeat_age = current_time - last_heartbeat

                            # If heartbeat is stale (> 5 minutes), consider task dead
                            if heartbeat_age > 300:
                                tasks_to_stop.append(
                                    {
                                        "arn": task_arn,
                                        "age_hours": task_age_seconds / 3600,
                                        "session_id": session_id,
                                        "reason": f"Stale heartbeat ({heartbeat_age:.0f}s old)",
                                    }
                                )
                        except (ValueError, TypeError):
                            pass

                    # Standard cleanup for older tasks
                    if task_age_seconds > 1800:  # 30 minutes
                        tasks_to_stop.append(
                            {
                                "arn": task_arn,
                                "age_hours": task_age_seconds / 3600,
                                "session_id": session_id or "unknown",
                                "reason": "Age limit exceeded",
                            }
                        )

        # Stop tasks
        for task_info in tasks_to_stop:
            session_id = task_info.get("session_id", "unknown")
            logger.info(
                "ECS task cleanup - stopping task",
                category=LogCategory.WORKER,
                session_id=session_id,
                task_arn=task_info["arn"],
                age_hours=task_info["age_hours"],
                reason=task_info.get("reason", "Unknown"),
                action="stopping",
            )
            logger.warning(
                f"Stopping ECS task: arn={task_info['arn'][-12:]}, "
                f"reason={task_info.get('reason')}, "
                f"age={task_info['age_hours']*60:.1f}min, "
                f"session_id={session_id}"
            )
            try:
                ecs_client.stop_task(
                    cluster=cluster,
                    task=task_info["arn"],
                    reason=f"Cleanup: {task_info.get('reason', 'Unknown')} (age: {task_info['age_hours']*60:.1f} min)",
                )
                stopped_count += 1
                logger.info(
                    "ECS task stopped",
                    category=LogCategory.WORKER,
                    session_id=session_id,
                    task_arn=task_info["arn"],
                    reason="cleanup_orphaned",
                    duration_seconds=task_info["age_hours"] * 3600,
                )
            except Exception as e:
                logger.error(
                    "Error stopping orphaned task",
                    category=LogCategory.WORKER,
                    error=str(e),
                    session_id=session_id,
                    task_arn=task_info["arn"],
                )

        return stopped_count

    except Exception as e:
        logger.error(
            "Error during ECS task cleanup", category=LogCategory.WORKER, error=str(e)
        )
        return stopped_count


async def _cleanup_old_ecs_tasks_with_retry(max_retries: int = 3) -> int:
    """Clean up old ECS tasks with retry logic."""
    total_cleaned = 0

    for attempt in range(max_retries):
        try:
            cleaned = await _cleanup_old_ecs_tasks()
            total_cleaned += cleaned

            if cleaned == 0:
                break  # No more tasks to clean

            if attempt < max_retries - 1:
                # Wait before next attempt
                await asyncio.sleep(2)

        except Exception as e:
            logger.error(f"Cleanup attempt {attempt + 1} failed: {e}")
            if attempt == max_retries - 1:
                raise

    return total_cleaned


async def cleanup_all_zombie_ecs_tasks() -> Dict[str, Any]:
    """
    Aggressively clean up all ECS tasks that don't have active sessions.
    This is useful for emergency cleanup when vCPU limits are hit.
    """
    try:
        ecs_client = _boto3_client("ecs")
        cluster = settings.CLUSTER
        redis = await _get_redis()

        # Get ALL running tasks (not just test-runner)
        response = ecs_client.list_tasks(cluster=cluster, desiredStatus="RUNNING")
        task_arns = response.get("taskArns", [])

        if not task_arns:
            return {"message": "No running tasks found", "stopped": 0}

        # Get task details
        tasks = ecs_client.describe_tasks(cluster=cluster, tasks=task_arns)

        stopped_count = 0
        active_count = 0
        errors = []

        for task in tasks.get("tasks", []):
            task_arn = task["taskArn"]
            task_def_arn = task.get("taskDefinitionArn", "")

            # Only process test-runner tasks
            if "test-runner" not in task_def_arn:
                continue

            # Extract session ID
            session_id = None
            for container in task.get("containers", []):
                for env in container.get("environment", []):
                    if env.get("name") == "SESSION_ID":
                        session_id = env.get("value")
                        break
                if session_id:
                    break

            # Check if session is active in Redis
            session_active = False
            if session_id:
                # Check multiple Redis keys that indicate an active session
                session_keys = [
                    f"ecs:task:{session_id}",
                    f"session:{session_id}",
                    f"runner:heartbeat:{session_id}",
                ]
                for key in session_keys:
                    if await redis.exists(key):
                        session_active = True
                        break

            if not session_active:
                # No active session - stop this task
                try:
                    logger.warning(
                        f"Emergency cleanup - stopping zombie task {task_arn[-12:]} "
                        f"(session: {session_id or 'unknown'}, no active Redis keys found)"
                    )
                    ecs_client.stop_task(
                        cluster=cluster,
                        task=task_arn,
                        reason=f"Emergency cleanup: No active session (task: {task_arn[-12:]})",
                    )
                    stopped_count += 1
                except Exception as e:
                    error_msg = f"Failed to stop {task_arn}: {str(e)}"
                    logger.error(error_msg)
                    errors.append(error_msg)
            else:
                active_count += 1

        return {
            "stopped": stopped_count,
            "active": active_count,
            "errors": errors,
            "message": f"Stopped {stopped_count} zombie tasks, kept {active_count} active tasks",
        }

    except Exception as e:
        logger.error(f"Error during zombie task cleanup: {e}")
        return {"error": str(e), "stopped": 0}


# New function to wait until DevTools is actually accessible
async def _wait_for_devtools(url: str, max_attempts: int = 600, delay: int = 1) -> bool:
    """Wait until the DevTools endpoint is accessible"""
    async with aiohttp.ClientSession() as session:
        for _attempt in range(1, max_attempts + 1):
            try:
                async with session.get(url, timeout=5) as response:
                    if response.status == 200:
                        await response.json()
                        return True
                    else:
                        pass
            except Exception:
                pass
            await asyncio.sleep(delay)
        raise RuntimeError(
            f"DevTools endpoint at {url} not reachable after {max_attempts} attempts"
        )


class ContainerManager:
    """Docker container manager for local development."""

    def __init__(self, image: str = "mcr.microsoft.com/playwright:v1.43.0-jammy"):
        """Initialize with Docker client and image name."""
        try:
            import docker

            self.client = docker.from_env()
            self.image = image
        except (ImportError, Exception) as e:
            raise RuntimeError(f"Failed to initialize Docker client: {e}") from e

    async def _wait_running(
        self,
        container_id: Optional[str],
        timeout: int = 30,
        sleep: float = 0.5,
    ) -> bool:
        """Wait for a container to be in the running state."""
        if container_id is None:
            return False

        start_time = time.time()
        while time.time() - start_time < timeout:
            try:
                container = self.client.containers.get(container_id)
                if container.status == "running":
                    return True
                await asyncio.sleep(sleep)
            except Exception as e:
                logger.error("Error checking container status: %s", e)
                return False
        return False

    async def _get_public_ip(
        self,
        container_id: Optional[str],
        timeout: int = 5,
        sleep: float = 0.2,
    ) -> Optional[str]:
        """Extract the public IPv4 address from the container."""
        if container_id is None:
            return None

        start_time = time.time()
        while time.time() - start_time < timeout:
            try:
                container = self.client.containers.get(container_id)
                if container.status != "running":
                    await asyncio.sleep(sleep)
                    continue

                # Ensure container.id is not None before using it
                if container.id is None:
                    await asyncio.sleep(sleep)
                    continue

                # Inspect the container to get the IP address
                container_info = self.client.api.inspect_container(container.id)
                networks = container_info["NetworkSettings"]["Networks"]

                # Try to get the IP address from the first network
                for _network_name, network_config in networks.items():
                    if "IPAddress" in network_config and network_config["IPAddress"]:
                        return str(network_config["IPAddress"])

                # If we get here, no IP address was found
                await asyncio.sleep(sleep)
            except Exception as e:
                logger.error("Error getting container IP: %s", e)
                return None
        return None
