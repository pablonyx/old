"""ECS launcher v2 that creates fresh runners for background jobs.

This launcher creates a new runner container for each job, which is appropriate
for background workers running on ECS instances separate from the API server.
"""
import asyncio
import json
import logging
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from typing import Any, AsyncIterator, Dict, List, Optional

import aiohttp
import boto3
from botocore.exceptions import ClientError

from backend.app.core.config import settings
from backend.app.core.schemas import StepStatus

# Use sync Redis client from centralized connection pool for Celery workers
from backend.app.db.redis import sync_redis_client as worker_redis
from backend.app.db.session import SessionLocal
from backend.app.features.runs.crud import create_step_result, get_run
from backend.app.features.runs.models import RunStatus
from backend.app.features.runs.schemas import StepResultCreate

logger = logging.getLogger(__name__)


def get_ecs_client() -> Any:
    """Get ECS client with proper credentials."""
    return boto3.client(
        "ecs",
        region_name=settings.AWS_REGION or "us-west-1",
    )


async def launch_runner_task(run_id: str, env: Dict[str, str]) -> Optional[str]:
    """Launch a fresh ECS runner task for this run."""
    ecs = get_ecs_client()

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

    cluster = settings.CLUSTER

    # Get task definition from Redis (dynamic) or fall back to environment variable
    # Use sync Redis operations to avoid event loop conflicts in Celery workers
    task_definition = await asyncio.to_thread(
        worker_redis.get, "runner:active_task_def"
    )
    if not task_definition:
        task_definition = settings.RUNNER_TASK_DEF

    # Prepare environment variables
    environment = [{"name": key, "value": str(value)} for key, value in env.items()]

    # Determine API host for WebSocket URL
    api_host = settings.API_PUBLIC_HOST
    if not api_host or "localhost" in api_host:
        logger.warning(
            "Run %s: API_PUBLIC_HOST is '%s', using 'api.withkeystone.com'",
            run_id,
            api_host,
        )
        api_host = "api.withkeystone.com"

    # Construct WebSocket URL for runner to connect to
    control_ws_url = f"wss://api.withkeystone.com/api/v1/ws/control/{run_id}"

    # Add runner-specific environment (matching container_manager.py)
    environment.extend(
        [
            {"name": "SESSION_ID", "value": run_id},
            {"name": "CONTROL_WS", "value": control_ws_url},
            {"name": "DEBUG", "value": "false"},
            {"name": "RUNNER_API_KEY", "value": settings.RUNNER_API_KEY},
            # Keep these from original for background worker context
            {"name": "RUNNER_VERSION", "value": "v2"},
            {"name": "RUNNER_MODE", "value": "background"},
            # Remove AWS credentials - use IAM role instead
            # {"name": "AWS_ACCESS_KEY_ID", "value": settings.AWS_ACCESS_KEY_ID},
            # {"name": "AWS_SECRET_ACCESS_KEY", "value": settings.AWS_SECRET_ACCESS_KEY},
        ]
    )

    logger.info("Run %s: 🚀 Launching ECS runner task...", run_id)
    logger.info("Run %s: Task definition: %s", run_id, task_definition)
    logger.info("Run %s: Cluster: %s", run_id, cluster)
    logger.info("Run %s: WebSocket URL: %s", run_id, control_ws_url)

    # Launch the task with retry logic (matching container_manager.py)
    max_retries = 3
    retry_delay = 5

    for attempt in range(max_retries):
        try:
            response = ecs.run_task(
                cluster=cluster,
                taskDefinition=task_definition,
                launchType="FARGATE",
                networkConfiguration={
                    "awsvpcConfiguration": {
                        "subnets": [settings.FARGATE_SUBNET],
                        "securityGroups": [settings.FARGATE_SG],
                        "assignPublicIp": "DISABLED",  # Use NAT Gateway for consistent IP
                    }
                },
                overrides={
                    "containerOverrides": [
                        {
                            "name": "runner",
                            "environment": environment,
                        }
                    ]
                },
                platformVersion="LATEST",
            )

            # If successful, break out of retry loop
            if response.get("tasks") and len(response["tasks"]) > 0:
                break

        except ClientError as e:
            logger.warning(
                "Run %s: Attempt %d/%d failed: %s", run_id, attempt + 1, max_retries, e
            )
            if attempt < max_retries - 1:
                logger.info("Run %s: Retrying in %d seconds...", run_id, retry_delay)
                await asyncio.sleep(retry_delay)
            else:
                logger.error("Run %s: All retry attempts failed", run_id)
                raise

    if response["tasks"]:
        task_arn = response["tasks"][0]["taskArn"]
        task = response["tasks"][0]
        cpu = int(task.get("cpu", "0"))
        memory = int(task.get("memory", "0"))
        vcpus = cpu / 1024.0

        logger.info("Run %s: ✅ ECS TASK LAUNCHED SUCCESSFULLY!", run_id)
        logger.info("Run %s: Task ARN: %s", run_id, task_arn)
        logger.info(
            "Run %s: Resource allocation: %.1f vCPUs, %d MB RAM",
            run_id,
            vcpus,
            memory,
        )
        logger.info(
            "Run %s: Task status: %s", run_id, task.get("lastStatus", "UNKNOWN")
        )

        # Store task mapping in Redis for tracking
        await asyncio.to_thread(
            worker_redis.set, f"ecs:task:{run_id}", task_arn, ex=7200
        )  # 2 hour expiry

        # ENHANCEMENT: Check task status after a short delay
        logger.info("Run %s: Waiting 5 seconds for container to start...", run_id)
        await asyncio.sleep(5)

        try:
            task_check = ecs.describe_tasks(cluster=cluster, tasks=[task_arn])
            if task_check["tasks"]:
                task_status = task_check["tasks"][0]
                last_status = task_status.get("lastStatus", "UNKNOWN")
                logger.info("Run %s: Task status after 5s: %s", run_id, last_status)

                # Check if task has already stopped
                if last_status == "STOPPED":
                    stop_reason = task_status.get("stoppedReason", "Unknown")
                    logger.error("Run %s: ❌ TASK STOPPED IMMEDIATELY!", run_id)
                    logger.error("Run %s: Stop reason: %s", run_id, stop_reason)

                    # Check container details
                    for container in task_status.get("containers", []):
                        name = container.get("name", "unknown")
                        exit_code = container.get("exitCode")
                        reason = container.get("reason", "")

                        logger.error(
                            "Run %s: Container '%s' exit code: %s",
                            run_id,
                            name,
                            exit_code,
                        )
                        if reason:
                            logger.error(
                                "Run %s: Container '%s' reason: %s",
                                run_id,
                                name,
                                reason,
                            )

                            # Common container start failures
                            if "CannotPullContainerError" in reason:
                                logger.error(
                                    "Run %s: ⚠️ CANNOT PULL IMAGE - Check ECR repository exists and permissions",
                                    run_id,
                                )
                                logger.error(
                                    "Run %s: Image: %s", run_id, task_definition
                                )
                            elif "ResourceInitializationError" in reason:
                                logger.error(
                                    "Run %s: ⚠️ RESOURCE INIT ERROR - Check task role permissions",
                                    run_id,
                                )
                            elif "DockerTimeoutError" in reason:
                                logger.error(
                                    "Run %s: ⚠️ DOCKER TIMEOUT - Image pull took too long",
                                    run_id,
                                )

                    return None

        except Exception as e:
            logger.warning("Run %s: Could not check task status: %s", run_id, e)

        return task_arn.decode() if isinstance(task_arn, bytes) else task_arn
    else:
        failures = response.get("failures", [])
        logger.error("Run %s: ❌ FAILED TO LAUNCH ECS TASK!", run_id)
        logger.error("Run %s: Failures: %s", run_id, failures)

        # Log specific failure reasons
        for failure in failures:
            reason = failure.get("reason", "Unknown")
            logger.error("Run %s: Failure reason: %s", run_id, reason)

            # Parse common ECS failure reasons
            if "RESOURCE:CPU" in reason:
                logger.error(
                    "Run %s: ⚠️  NO CPU AVAILABLE - vCPU limit exhausted!", run_id
                )
                logger.error(
                    "Run %s: SOLUTION: Stop unused tasks or increase vCPU limit",
                    run_id,
                )
            elif "RESOURCE:MEMORY" in reason:
                logger.error(
                    "Run %s: ⚠️  NO MEMORY AVAILABLE - Memory limit exhausted!",
                    run_id,
                )
            elif "No space" in reason:
                logger.error("Run %s: ⚠️  No space on container instances", run_id)
            elif "cannot pull container image" in reason:
                logger.error(
                    "Run %s: ⚠️  Cannot pull container image - check ECR permissions",
                    run_id,
                )
            elif "AGENT" in reason:
                logger.error(
                    "Run %s: ⚠️  ECS agent issue - check container instances",
                    run_id,
                )

        return None


async def wait_for_runner_in_registry(run_id: str, timeout: float = 30.0) -> bool:
    """Wait for the runner to appear in the WebSocket registry."""
    import aiohttp

    from backend.app.core.config import settings

    start_time = asyncio.get_event_loop().time()
    check_interval = 1.0
    checks_made = 0

    # Use the API endpoint to check connection status
    api_base_url = settings.API_BASE_URL or "https://api.withkeystone.com"
    check_url = f"{api_base_url}/api/v1/connection-status/{run_id}"

    async with aiohttp.ClientSession() as session:
        while asyncio.get_event_loop().time() - start_time < timeout:
            try:
                # Check via API endpoint (which has access to the registry)
                async with session.get(check_url) as resp:
                    if resp.status == 200:
                        data = await resp.json()
                        if data.get("has_agent"):
                            logger.info(
                                "Run %s: ✅ RUNNER CONNECTED! Control connection confirmed via API",
                                run_id,
                            )
                            logger.info(
                                "Run %s: Connection established successfully after %.1fs",
                                run_id,
                                asyncio.get_event_loop().time() - start_time,
                            )
                            return True
            except Exception as e:
                logger.warning(
                    "Run %s: Error checking connection status: %s", run_id, str(e)
                )

            await asyncio.sleep(check_interval)
            elapsed = asyncio.get_event_loop().time() - start_time
            checks_made += 1

            # Log progress every 5 seconds
            if checks_made % 5 == 0:
                logger.info(
                    "Run %s: Still waiting for runner... (%.1fs / %.1fs elapsed)",
                    run_id,
                    elapsed,
                    timeout,
                )

    logger.error(
        "Run %s: ❌ TIMEOUT! Runner failed to connect after %.1fs", run_id, timeout
    )
    logger.error(
        "Run %s: Possible reasons: Container crashed, network issues, or vCPU exhaustion",
        run_id,
    )
    return False


@asynccontextmanager
async def launch(
    run_id: str,
    cmds: List[Dict[str, Any]],
    env: Optional[Dict[str, str]] = None,
    files_dir: Optional[str] = None,
    base_url: Optional[str] = None,
    steps: Optional[List[Any]] = None,  # Add steps parameter for tracking
) -> AsyncIterator[AsyncIterator[Dict[str, Any]]]:
    """Launch a fresh runner container via ECS for Runner v2."""
    logger.info("Run %s: ECS launcher v2 - launching fresh runner", run_id)

    # Initialize database session if steps are provided
    db = None
    run = None
    step_results = {}
    overall_failed = False

    if steps:
        db = SessionLocal()
        try:
            run = get_run(db, run_id)
            if not run:
                logger.error("Run %s: Not found in database", run_id)
            else:
                logger.info(
                    "Run %s: Database session initialized for step tracking", run_id
                )
                # Debug: Log command structure
                logger.info(
                    "Run %s: Commands passed to launcher: %d commands for %d steps",
                    run_id,
                    len(cmds),
                    len(steps),
                )
                logger.debug(
                    "Run %s: Commands: %s",
                    run_id,
                    [{"id": cmd.get("id"), "verb": cmd.get("verb")} for cmd in cmds],
                )
                logger.debug(
                    "Run %s: Steps: %s",
                    run_id,
                    [
                        {
                            "id": step.id,
                            "type": step.type.value
                            if hasattr(step, "type")
                            else "unknown",
                        }
                        for step in steps
                    ],
                )
        except Exception as e:
            logger.error("Run %s: Failed to get run from database: %s", run_id, e)
            if db:
                db.close()
                db = None

    # Launch the ECS task
    task_arn = await launch_runner_task(run_id, env or {})
    if not task_arn:
        raise RuntimeError("Failed to launch ECS runner task")

    # Wait for the runner to connect to the API server
    logger.info("Run %s: ⏳ WAITING FOR RUNNER TO CONNECT...", run_id)
    logger.info("Run %s: Expected session ID: %s", run_id, run_id)
    logger.info("Run %s: Runner will connect to: /api/v1/ws/control/%s", run_id, run_id)

    # Give the container a moment to start up
    logger.info("Run %s: Giving container 2 seconds to initialize...", run_id)
    await asyncio.sleep(2)

    # Wait for runner to appear in registry
    timeout = 60.0
    logger.info(
        "Run %s: 🔍 Checking for runner connection (timeout: %ds)...",
        run_id,
        int(timeout),
    )
    connected = await wait_for_runner_in_registry(run_id, timeout=timeout)
    if not connected:
        # Stop the ECS task since it failed to connect
        logger.error("Run %s: ❌ RUNNER CONNECTION FAILED!", run_id)
        logger.error("Run %s: Task ARN: %s", run_id, task_arn)
        logger.error("Run %s: Attempting to stop the orphaned ECS task...", run_id)

        try:
            ecs = get_ecs_client()

            # First check the task status
            task_info = ecs.describe_tasks(
                cluster=settings.CLUSTER or "keystone-cluster", tasks=[task_arn]
            )
            if task_info["tasks"]:
                task = task_info["tasks"][0]
                logger.error("Run %s: Task status: %s", run_id, task.get("lastStatus"))
                logger.error(
                    "Run %s: Task stop reason: %s",
                    run_id,
                    task.get("stopReason", "None"),
                )

                # Check container exit codes and reasons
                for container in task.get("containers", []):
                    container_name = container.get("name", "unknown")
                    exit_code = container.get("exitCode")
                    last_status = container.get("lastStatus", "unknown")
                    reason = container.get("reason", "")

                    logger.error(
                        "Run %s: Container '%s' status: %s",
                        run_id,
                        container_name,
                        last_status,
                    )

                    if exit_code is not None:
                        logger.error(
                            "Run %s: Container '%s' exited with code: %s",
                            run_id,
                            container_name,
                            exit_code,
                        )

                        # Common exit codes
                        if exit_code == 0:
                            logger.error(
                                "Run %s: ⚠️  Container exited cleanly but didn't connect - check CONTROL_WS URL",
                                run_id,
                            )
                        elif exit_code == 1:
                            logger.error(
                                "Run %s: ⚠️  Container crashed - check logs in CloudWatch",
                                run_id,
                            )
                        elif exit_code == 125:
                            logger.error(
                                "Run %s: ⚠️  Docker run failed - check container configuration",
                                run_id,
                            )
                        elif exit_code == 126:
                            logger.error(
                                "Run %s: ⚠️  Container command not executable", run_id
                            )
                        elif exit_code == 127:
                            logger.error(
                                "Run %s: ⚠️  Container command not found", run_id
                            )

                    if reason:
                        logger.error("Run %s: Container reason: %s", run_id, reason)

                        # Parse common container failure reasons
                        if "CannotPullContainerError" in reason:
                            logger.error(
                                "Run %s: ⚠️  Cannot pull image - check ECR repository and permissions",
                                run_id,
                            )
                        elif "OutOfMemoryError" in reason:
                            logger.error(
                                "Run %s: ⚠️  Container ran out of memory", run_id
                            )
                        elif "ResourceInitializationError" in reason:
                            logger.error(
                                "Run %s: ⚠️  Failed to initialize resources - check task role",
                                run_id,
                            )

            # Stop the task
            ecs.stop_task(
                cluster=settings.CLUSTER or "keystone-cluster",
                task=task_arn,
                reason=f"Runner failed to connect within {timeout}s",
            )
            logger.info("Run %s: ✅ Successfully stopped orphaned ECS task", run_id)
        except Exception as e:
            logger.error("Run %s: ⚠️  Failed to stop ECS task: %s", run_id, e)

        # Provide diagnostic summary
        logger.error("Run %s: " + "=" * 50, run_id)
        logger.error("Run %s: DIAGNOSTIC SUMMARY", run_id)
        logger.error("Run %s: " + "=" * 50, run_id)
        logger.error("Run %s: 1. Task was launched: YES", run_id)
        logger.error("Run %s: 2. Task ARN: %s", run_id, task_arn.split("/")[-1])
        logger.error(
            "Run %s: 3. Expected WebSocket: /api/v1/ws/control/%s", run_id, run_id
        )
        logger.error("Run %s: 4. Runner connected: NO", run_id)
        logger.error("Run %s: " + "=" * 50, run_id)
        logger.error("Run %s: NEXT STEPS:", run_id)
        logger.error(
            "Run %s: - Check CloudWatch logs for task %s",
            run_id,
            task_arn.split("/")[-1],
        )
        logger.error(
            "Run %s: - Verify CONTROL_WS environment variable is correct", run_id
        )
        logger.error("Run %s: - Check if runner can reach api.withkeystone.com", run_id)
        logger.error(
            "Run %s: - Verify task has internet access (assignPublicIp: ENABLED)",
            run_id,
        )
        logger.error("Run %s: " + "=" * 50, run_id)

        raise RuntimeError(
            f"Runner failed to connect within {timeout}s - check CloudWatch logs for details"
        )

    # Open our own WebSocket connection to receive events
    logger.info("Run %s: Opening WebSocket connection to runner", run_id)

    # Get API host and runner API key from settings
    api_host = settings.API_PUBLIC_HOST or "api.withkeystone.com"
    runner_api_key = (
        settings.RUNNER_API_KEY if hasattr(settings, "RUNNER_API_KEY") else None
    )

    try:
        async with aiohttp.ClientSession() as session:
            # Connect to STEPS channel (not control) for sending commands
            steps_ws_url = f"wss://{api_host}/api/v1/ws/steps/{run_id}"
            headers = {"X-Runner-API-Key": runner_api_key} if runner_api_key else {}

            async with session.ws_connect(
                steps_ws_url,
                headers=headers,
                heartbeat=30,
                timeout=aiohttp.ClientWSTimeout(ws_close=300),
            ) as ws:
                logger.info(
                    "Run %s: WebSocket connected to steps channel at %s",
                    run_id,
                    steps_ws_url,
                )

                # Send start_screencast command (runner v2 compatibility)
                start_msg = {
                    "type": "start_screencast",
                    "payload": {
                        "sessionId": run_id,
                        "baseUrl": base_url or "",
                    },
                }

                await ws.send_json(start_msg)

                # Give runner a moment to process start_screencast
                await asyncio.sleep(0.5)

                # Send environment setup if needed
                if env or base_url:
                    logger.info(
                        "Run %s: Environment will be passed through execute commands",
                        run_id,
                    )

                # Send all commands via WebSocket
                for i, cmd in enumerate(cmds):
                    execute_msg = {"type": "execute", "payload": cmd}

                    logger.info(
                        "Run %s: Sending command %d/%d: verb=%s, id=%s, args=%s",
                        run_id,
                        i + 1,
                        len(cmds),
                        cmd.get("verb", "unknown"),
                        cmd.get("id", "unknown"),
                        list(cmd.get("args", {}).keys()) if cmd.get("args") else [],
                    )

                    await ws.send_json(execute_msg)

                    # Small delay between commands
                    if i < len(cmds) - 1:
                        await asyncio.sleep(0.05)

                logger.info(
                    "Run %s: All %d commands sent via WebSocket", run_id, len(cmds)
                )

                # Send SESSION_END command to trigger artifact upload
                session_end_msg = {
                    "type": "execute",
                    "payload": {
                        "verb": "SESSION_END",
                        "id": f"{run_id}_session_end",
                        "args": {},
                    },
                }

                # Add delay before SESSION_END to ensure previous commands complete
                await asyncio.sleep(0.5)

                logger.info(
                    "Run %s: Sending SESSION_END command to trigger artifact upload",
                    run_id,
                )
                await ws.send_json(session_end_msg)
                logger.info("Run %s: SESSION_END command sent", run_id)

                async def _iter_stream() -> AsyncIterator[Dict[str, Any]]:
                    """Read events from steps WebSocket channel."""
                    event_count = 0
                    done_with_commands = False
                    last_event_time = asyncio.get_event_loop().time()
                    timeout_seconds = 120

                    logger.info("Run %s: Starting event stream reader", run_id)

                    try:
                        while True:
                            try:
                                # Read from WebSocket with timeout
                                msg = await asyncio.wait_for(
                                    ws.receive(),
                                    timeout=5.0,
                                )
                                last_event_time = asyncio.get_event_loop().time()

                                if msg.type == aiohttp.WSMsgType.TEXT:
                                    event = json.loads(msg.data)
                                    event_count += 1

                                    # Log the full event for debugging
                                    logger.info(
                                        "Run %s: Received event %d: %s - Full event: %s",
                                        run_id,
                                        event_count,
                                        event.get(
                                            "type", event.get("event", "unknown")
                                        ),
                                        json.dumps(event)[:200],  # First 200 chars
                                    )

                                    # Handle command status events with v1 conversion
                                    if event.get("event") == "command_status":
                                        status = event.get("status")
                                        logger.info(
                                            "Run %s: Command status event - id=%s, status=%s, verb=%s, has_error=%s, has_store=%s",
                                            run_id,
                                            event.get("id", "unknown"),
                                            status,
                                            event.get("verb", "unknown"),
                                            bool(event.get("error")),
                                            bool(event.get("store")),
                                        )

                                        # Extract verb from event
                                        verb = event.get("verb", "")

                                        # Convert to v1 format for compatibility
                                        v1_event = {
                                            "event": "command_status",
                                            "cmd": event.get(
                                                "id", ""
                                            ),  # Use id as cmd for v1 compatibility
                                            "verb": verb,
                                            "status": event.get("status", ""),
                                            "error": event.get("error"),
                                            "errorDetails": event.get("errorDetails"),
                                            "store": event.get("store"),
                                        }

                                        # Forward v1 event
                                        yield v1_event

                                        # Store step results if database is available
                                        logger.debug(
                                            "Run %s: Step tracking check - db=%s, steps=%s, cmd=%s, status=%s, verb=%s",
                                            run_id,
                                            db is not None,
                                            steps is not None and len(steps) > 0,
                                            v1_event.get("cmd"),
                                            v1_event.get("status"),
                                            v1_event.get("verb"),
                                        )
                                        # Skip SESSION_END - it has no corresponding step
                                        if v1_event.get("verb") == "SESSION_END":
                                            logger.debug(
                                                "Run %s: Skipping SESSION_END command for step tracking",
                                                run_id,
                                            )
                                        elif (
                                            db
                                            and steps
                                            and v1_event.get("cmd")
                                            and v1_event.get("status")
                                        ):
                                            cmd_id = v1_event.get("cmd", "")
                                            logger.info(
                                                "Run %s: Processing step result for cmd_id=%s, status=%s",
                                                run_id,
                                                cmd_id,
                                                v1_event.get("status"),
                                            )
                                            status_value = v1_event.get(
                                                "status"
                                            )  # "passed" or "failed"

                                            # Find which step this belongs to
                                            logger.debug(
                                                "Run %s: Looking for cmd_id=%s in %d commands (steps count: %d)",
                                                run_id,
                                                cmd_id,
                                                len(cmds),
                                                len(steps),
                                            )
                                            matched = False
                                            for idx, cmd in enumerate(cmds):
                                                logger.debug(
                                                    "Run %s: Checking cmd[%d].id=%s against cmd_id=%s",
                                                    run_id,
                                                    idx,
                                                    cmd.get("id", "NO_ID"),
                                                    cmd_id,
                                                )
                                                if cmd.get("id") == cmd_id:
                                                    # Check if this command has a corresponding step
                                                    if idx >= len(steps):
                                                        logger.debug(
                                                            "Run %s: Command %s at index %d has no corresponding step (steps count: %d)",
                                                            run_id,
                                                            cmd_id,
                                                            idx,
                                                            len(steps),
                                                        )
                                                        break

                                                    matched = True
                                                    step = steps[idx]
                                                    logger.info(
                                                        "Run %s: Matched command %s to step %d (step type: %s)",
                                                        run_id,
                                                        cmd_id,
                                                        idx,
                                                        step.type.value
                                                        if hasattr(step, "type")
                                                        else "unknown",
                                                    )

                                                    # Track step result
                                                    if idx not in step_results:
                                                        step_results[idx] = {
                                                            "step": step,
                                                            "started_at": datetime.now(
                                                                timezone.utc
                                                            ),
                                                            "status": "running",
                                                            "commands": [],
                                                            "store": {},
                                                        }

                                                    step_results[idx][
                                                        "commands"
                                                    ].append(
                                                        {
                                                            "id": cmd_id,
                                                            "status": status_value,
                                                            "error": v1_event.get(
                                                                "error"
                                                            ),
                                                            "verb": v1_event.get(
                                                                "verb"
                                                            ),
                                                        }
                                                    )

                                                    # Update variables from store
                                                    if v1_event.get("store"):
                                                        # Log store keys for debugging
                                                        logger.info(
                                                            "Run %s: Step %d store keys: %s",
                                                            run_id,
                                                            idx,
                                                            list(
                                                                v1_event.get(
                                                                    "store", {}
                                                                ).keys()
                                                            ),
                                                        )

                                                        step_results[idx][
                                                            "store"
                                                        ].update(v1_event["store"])

                                                        # Extract timing data
                                                        if (
                                                            "__timing"
                                                            in v1_event["store"]
                                                        ):
                                                            timing_data = v1_event[
                                                                "store"
                                                            ]["__timing"]

                                                            logger.info(
                                                                "Run %s: Found __timing data for step %s: %s",
                                                                run_id,
                                                                cmd_id,
                                                                timing_data,
                                                            )

                                                            if "start" in timing_data:
                                                                step_results[idx][
                                                                    "started_at"
                                                                ] = datetime.fromtimestamp(
                                                                    timing_data["start"]
                                                                    / 1000.0,
                                                                    tz=timezone.utc,
                                                                )
                                                                logger.info(
                                                                    "Run %s: Updated step %s started_at to %s",
                                                                    run_id,
                                                                    cmd_id,
                                                                    step_results[idx][
                                                                        "started_at"
                                                                    ],
                                                                )

                                                            if "end" in timing_data:
                                                                step_results[idx][
                                                                    "ended_at"
                                                                ] = datetime.fromtimestamp(
                                                                    timing_data["end"]
                                                                    / 1000.0,
                                                                    tz=timezone.utc,
                                                                )

                                                            if (
                                                                "duration"
                                                                in timing_data
                                                            ):
                                                                step_results[idx][
                                                                    "duration_ms"
                                                                ] = timing_data[
                                                                    "duration"
                                                                ]
                                                                logger.info(
                                                                    "Run %s: Set duration_ms=%d for step %s (idx=%d)",
                                                                    run_id,
                                                                    timing_data[
                                                                        "duration"
                                                                    ],
                                                                    cmd_id,
                                                                    idx,
                                                                )

                                                    # Update step status
                                                    if status_value in [
                                                        "failed",
                                                        "error",
                                                    ]:
                                                        logger.info(
                                                            "Run %s: Step %d (cmd_id=%s) marked as FAILED, error: %s",
                                                            run_id,
                                                            idx,
                                                            cmd_id,
                                                            v1_event.get("error"),
                                                        )
                                                        step_results[idx][
                                                            "status"
                                                        ] = "failed"
                                                        step_results[idx][
                                                            "error"
                                                        ] = v1_event.get("error")
                                                    elif (
                                                        status_value == "passed"
                                                        and step_results[idx]["status"]
                                                        == "running"
                                                    ):
                                                        logger.info(
                                                            "Run %s: Step %d (cmd_id=%s) marked as PASSED",
                                                            run_id,
                                                            idx,
                                                            cmd_id,
                                                        )
                                                        step_results[idx][
                                                            "status"
                                                        ] = "passed"
                                                    else:
                                                        logger.warning(
                                                            "Run %s: Step %d (cmd_id=%s) status=%s but current status=%s",
                                                            run_id,
                                                            idx,
                                                            cmd_id,
                                                            status_value,
                                                            step_results[idx]["status"],
                                                        )

                                                    break

                                            if not matched:
                                                logger.debug(
                                                    "Run %s: No match found for command %s in %d commands (probably SESSION_END or other system command)",
                                                    run_id,
                                                    cmd_id,
                                                    len(cmds),
                                                )

                                    else:
                                        # Forward all other events as-is
                                        yield event

                                    # Track completed commands (outside of command_status block)
                                    if event.get(
                                        "event"
                                    ) == "command_status" and event.get("status") in [
                                        "passed",
                                        "error",
                                        "failed",
                                    ]:
                                        # Track overall failure status
                                        if event.get("status") in ["error", "failed"]:
                                            logger.info(
                                                "Run %s: Command %s failed, marking overall run as failed",
                                                run_id,
                                                event.get("id", "unknown"),
                                            )
                                        # Count how many commands we've received responses for
                                        cmd_id = event.get("id", "")
                                        if cmd_id:
                                            # Check if this is the SESSION_END response
                                            if cmd_id == f"{run_id}_session_end":
                                                logger.info(
                                                    "Run %s: SESSION_END completed, artifacts should be uploaded",
                                                    run_id,
                                                )
                                                done_with_commands = True
                                                # Give a bit of time for any final events
                                                await asyncio.sleep(2.0)
                                                break
                                            # Check if this is the last regular command
                                            elif cmd_id.endswith(f"_{len(cmds)-1}"):
                                                logger.info(
                                                    "Run %s: All regular commands processed, waiting for SESSION_END",
                                                    run_id,
                                                )

                                    # Check for final events
                                    if event.get("event") in [
                                        "end",
                                        "runner_end",
                                        "test_complete",
                                    ]:
                                        logger.info(
                                            "Run %s: Received end event: %s",
                                            run_id,
                                            event.get("event"),
                                        )
                                        break

                                elif msg.type in [
                                    aiohttp.WSMsgType.CLOSED,
                                    aiohttp.WSMsgType.ERROR,
                                ]:
                                    logger.warning(
                                        "Run %s: WebSocket closed/error: %s",
                                        run_id,
                                        msg,
                                    )
                                    break

                            except asyncio.TimeoutError:
                                # Check overall timeout
                                elapsed = (
                                    asyncio.get_event_loop().time() - last_event_time
                                )
                                if elapsed > timeout_seconds:
                                    logger.error(
                                        "Run %s: No events received for %ds, timing out",
                                        run_id,
                                        timeout_seconds,
                                    )
                                    break

                                # If we've processed all commands and haven't heard anything for 30s, assume done
                                if done_with_commands and elapsed > 30:
                                    logger.info(
                                        "Run %s: All commands done, no activity for 30s, ending stream",
                                        run_id,
                                    )
                                    break

                    except Exception as e:
                        logger.error(
                            "Run %s: Error in event stream: %s",
                            run_id,
                            e,
                            exc_info=True,
                        )
                        raise

                    finally:
                        logger.info(
                            "Run %s: Event stream ended. Total events: %d",
                            run_id,
                            event_count,
                        )

                # Yield the event stream iterator
                yield _iter_stream()

                # After stream completes, save results to database if available
                if db and run and steps:
                    logger.info(
                        "Run %s: Saving step results to database - %d steps, %d results tracked",
                        run_id,
                        len(steps),
                        len(step_results),
                    )

                    # Log step_results contents for debugging
                    logger.info(
                        "Run %s: step_results contents: %s",
                        run_id,
                        {
                            idx: {
                                "status": data.get("status"),
                                "commands": len(data.get("commands", [])),
                                "has_error": bool(data.get("error")),
                                "has_store": bool(data.get("store")),
                            }
                            for idx, data in step_results.items()
                        },
                    )

                    # Create StepResult entries and count statuses
                    step_counters = {"total": 0, "passed": 0, "failed": 0, "skipped": 0}

                    for idx, step in enumerate(steps):
                        result_data = step_results.get(
                            idx,
                            {
                                "step": step,
                                "status": "skipped",
                                "started_at": datetime.now(timezone.utc),
                            },
                        )

                        logger.info(
                            "Run %s: Processing step %d - found_in_results=%s, status=%s",
                            run_id,
                            idx,
                            idx in step_results,
                            result_data.get("status", "skipped"),
                        )

                        status = StepStatus.passed
                        if result_data["status"] == "failed":
                            status = StepStatus.failed
                        elif result_data["status"] == "skipped":
                            status = StepStatus.skipped

                        # Calculate duration_ms - prefer the runner-provided duration
                        duration_ms = result_data.get("duration_ms")
                        started_at = result_data.get(
                            "started_at", datetime.now(timezone.utc)
                        )
                        ended_at = result_data.get(
                            "ended_at", datetime.now(timezone.utc)
                        )

                        # If we don't have duration from runner, calculate it
                        if duration_ms is None and isinstance(started_at, datetime):
                            duration_ms = int(
                                (ended_at - started_at).total_seconds() * 1000
                            )

                        try:
                            # Extract description from step payload
                            step_description = None
                            if hasattr(step, "payload") and step.payload:
                                step_description = step.payload.get(
                                    "description"
                                ) or step.payload.get("title")

                            step_result = StepResultCreate(
                                run_id=run_id,
                                order=idx,
                                action_id=str(step.id),
                                status=status,
                                started_at=started_at,
                                ended_at=ended_at,
                                duration_ms=duration_ms,
                                error_message=result_data.get("error"),
                                stored_vars=result_data.get("store", {}),
                                verb=step.type if hasattr(step, "type") else None,
                                description=step_description,
                            )

                            logger.info(
                                "Run %s: Creating StepResult for step %d - action_id=%s, status=%s, duration_ms=%s, type=%s, description=%s",
                                run_id,
                                idx,
                                str(step.id),
                                status.value,
                                duration_ms,
                                step.type.value if hasattr(step, "type") else "unknown",
                                step_description or "no description",
                            )

                            await asyncio.to_thread(create_step_result, db, step_result)

                            # Count step statuses
                            step_counters["total"] += 1
                            if status == StepStatus.passed:
                                step_counters["passed"] += 1
                            elif status == StepStatus.failed:
                                step_counters["failed"] += 1
                            elif status == StepStatus.skipped:
                                step_counters["skipped"] += 1

                        except Exception as e:
                            logger.error(
                                "Run %s: Failed to create step result for step %d: %s",
                                run_id,
                                idx,
                                e,
                            )

                    # Update run status and step counts
                    try:
                        run.status = (
                            RunStatus.failed if overall_failed else RunStatus.completed
                        )
                        run.ended_at = datetime.now(timezone.utc)
                        run.steps_total = step_counters["total"]
                        run.steps_passed = step_counters["passed"]
                        run.steps_failed = step_counters["failed"]
                        run.steps_error = step_counters[
                            "failed"
                        ]  # For backward compatibility

                        # Set artifact URLs (runner v2 uploads to S3 in SESSION_END handler)
                        if settings.S3_BUCKET:
                            s3_bucket = settings.S3_BUCKET
                            s3_prefix = f"runs/{run_id}"

                            run.logs_url = (
                                f"s3://{s3_bucket}/{s3_prefix}/console.ndjson.gz"
                            )
                            run.network_url = (
                                f"s3://{s3_bucket}/{s3_prefix}/network.har.gz"
                            )
                            run.artefacts_url = (
                                f"s3://{s3_bucket}/{s3_prefix}/manifest.json"
                            )
                            run.frames_url = f"s3://{s3_bucket}/{s3_prefix}/frames"
                            run.timeline_url = f"s3://{s3_bucket}/{s3_prefix}"
                            run.rrweb_url = (
                                f"s3://{s3_bucket}/{s3_prefix}/rrweb.ndjson.gz"
                            )

                            logger.info(
                                "Run %s: Set artifact URLs, artifacts will be available at %s",
                                run_id,
                                run.artefacts_url,
                            )

                        # Calculate and save run duration
                        if run.started_at:
                            duration = (run.ended_at - run.started_at).total_seconds()
                            run.duration_ms = int(duration * 1000)

                        await asyncio.to_thread(db.commit)

                        logger.info(
                            "Run %s: Database updated - status: %s, steps: %d/%d passed",
                            run_id,
                            run.status.value,
                            step_counters["passed"],
                            step_counters["total"],
                        )

                    except Exception as e:
                        logger.error(
                            "Run %s: Failed to update run status: %s", run_id, e
                        )
                        await asyncio.to_thread(db.rollback)

    except Exception as e:
        logger.error("Run %s: Error in ECS launcher v2: %s", run_id, e, exc_info=True)
        # Set overall_failed flag to ensure run is marked as failed
        overall_failed = True
        raise
    finally:
        # Clean up - stop the ECS task
        try:
            task_arn = await asyncio.to_thread(worker_redis.get, f"ecs:task:{run_id}")
            if task_arn:
                logger.info("Run %s: Stopping ECS task %s", run_id, task_arn)

                ecs = get_ecs_client()
                ecs.stop_task(
                    cluster=settings.CLUSTER,
                    task=task_arn,
                    reason=f"Test run {run_id} completed",
                )
                logger.info("Run %s: Successfully stopped ECS task", run_id)

                # Clean up Redis key
                await asyncio.to_thread(worker_redis.delete, f"ecs:task:{run_id}")
            else:
                logger.warning("Run %s: No task ARN found in Redis for cleanup", run_id)
        except Exception as e:
            logger.warning("Run %s: Failed to stop ECS task: %s", run_id, e)

        logger.info("Run %s: Launcher cleanup complete", run_id)

        # Clean up database session
        if db:
            try:
                db.close()
                logger.info("Run %s: Database session closed", run_id)
            except Exception as e:
                logger.warning(
                    "Run %s: Failed to close database session: %s", run_id, e
                )
