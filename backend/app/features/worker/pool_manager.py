"""Pool Manager - Celery beat task for runner pool reconciliation."""

import asyncio
import json
import os
import socket
import time
from datetime import datetime
from typing import Any, Dict, List, Optional, Set, Tuple, TypedDict, cast

import boto3
import redis.asyncio as aioredis
from celery import Task

from backend.app.core import settings
from backend.app.core.category_logger import LogCategory, get_logger
from backend.app.core.redis_lock import redis_lock
from backend.app.features.worker import pool_service
from backend.app.features.worker.runner_logger import runner_logger
from backend.app.tasks import celery_app

# Initialize logger
logger = get_logger(__name__)


class PoolItem(TypedDict):
    """Runner pool item stored in Redis."""

    task_arn: str
    devtools_url: str
    digest: str
    leased: bool
    pooled_at: int  # Unix timestamp


# Pool management constants
PENDING_RUNNERS_KEY = "warm_pool:pending"
PENDING_RUNNER_TTL = 120  # 2 minutes max pending time

# Prometheus metrics (will be imported from PR-07)
try:
    from backend.app.features.metrics.prometheus import (
        runner_launch_fail_total,
        runner_pool_drain_total,
        runner_pool_idle,
        runner_pool_launch_total,
        runner_pool_leased,
    )

    METRICS_ENABLED = True
except ImportError:
    METRICS_ENABLED = False
    logger.warning(
        "Prometheus metrics not available for pool manager", category=LogCategory.WORKER
    )


class PoolManagerTask(Task):
    """Celery task for pool reconciliation."""

    name = "backend.app.features.worker.pool_manager.reconcile"

    def run(self) -> None:
        """Synchronous wrapper for async reconcile."""
        import asyncio

        # Create a new event loop for this task to avoid conflicts
        # with the global Redis client bound to the worker's main loop
        loop = asyncio.new_event_loop()
        asyncio.set_event_loop(loop)

        try:
            # Run the reconcile function in the new loop
            loop.run_until_complete(reconcile())
        finally:
            # Clean up the loop
            loop.close()
            # Reset the event loop to None to avoid issues
            asyncio.set_event_loop(None)


# Register the task
pool_manager_task = PoolManagerTask()
celery_app.register_task(pool_manager_task)


async def reconcile() -> None:
    """
    Main reconciliation loop - single writer to ecs:pool.

    Algorithm:
    1. Acquire lock
    2. Load current state (pool, AWS tasks, digests)
    3. Expire dead tasks
    4. Drain mismatched digests
    5. Scale towards desired_idle
    6. Update metrics
    """
    if not settings.POOL_MANAGER_ENABLED:
        logger.debug("Pool manager is disabled", category=LogCategory.WORKER)
        return

    # Skip pool reconciliation in local development mode
    if settings.LOCAL_DEV:
        logger.debug(
            "Pool manager skipped in local development mode",
            category=LogCategory.WORKER,
        )
        return

    # Use the global Redis connection pool instead of creating new connections
    from backend.app.redis_client import get_redis

    redis = None
    try:
        redis = await get_redis()

        # Check for emergency mode
        emergency_mode = await redis.get("pool:emergency_mode")
        if emergency_mode:
            logger.warning(
                "Pool manager skipping reconciliation due to emergency mode",
                category=LogCategory.WORKER,
            )
            return

        # Try to acquire lock
        async with redis_lock(redis, "warm_pool_lock", ttl=5) as acquired:
            if not acquired:
                logger.warning(
                    "Failed to acquire pool lock, another reconcile in progress"
                )
                return

            try:
                await _reconcile_pool(redis)
            except Exception as e:
                logger.error(f"Pool reconciliation failed: {e}", exc_info=True)
    except Exception as e:
        logger.error(f"Failed to get Redis connection: {e}")
    finally:
        # Don't close the global connection pool
        pass


async def _reconcile_pool(redis: aioredis.Redis) -> None:
    """Internal reconciliation logic."""
    start_time = time.time()

    # Add distributed lock to prevent concurrent reconciliation
    lock_key = "warm_pool:reconcile:lock"
    lock_value = f"{socket.gethostname()}:{os.getpid()}:{time.time()}"

    # Try to acquire lock with 60s expiry
    acquired = await redis.set(lock_key, lock_value, nx=True, ex=60)
    if not acquired:
        logger.info(
            "Another reconciliation in progress, skipping", category=LogCategory.WORKER
        )
        return

    try:
        logger.info("Starting pool reconciliation", category=LogCategory.WORKER)
        runner_logger.pool_reconciliation_start()
        logger.info(
            f"[WARM_POOL] RECONCILE.START | "
            f"target_idle={settings.POOL_TARGET_IDLE} | "
            f"max_idle={settings.POOL_MAX_IDLE} | "
            f"min_idle={settings.POOL_MIN_IDLE}"
        )

        # 1. Get current pool state INCLUDING pending runners
        idle_meta = await pool_service.list_idle_meta()
        in_use_meta = await pool_service.list_in_use_meta()

        # Convert to legacy format for compatibility
        pool_items = [
            (
                {
                    "task_arn": item["taskArn"],
                    "devtools_url": item["devToolsUrl"],
                    "digest": item["digest"],
                    "leased": item["leased"],
                },
                item["pooled_at"],
            )
            for item in idle_meta + in_use_meta
        ]

        idle_count = len(idle_meta)
        leased_count = len(in_use_meta)

        # Get pending runners count
        pending_runners = await cast(Any, redis.smembers(PENDING_RUNNERS_KEY))
        pending_count = len(pending_runners)

        # Clean up stale pending runners (older than TTL)
        current_time = time.time()
        stale_pending = []
        for runner_data in pending_runners:
            try:
                runner = json.loads(runner_data)
                launch_time = runner.get("launched_at", 0)
                if current_time - launch_time > PENDING_RUNNER_TTL:
                    stale_pending.append(runner_data)
            except Exception:
                stale_pending.append(runner_data)

        if stale_pending:
            await cast(Any, redis.srem(PENDING_RUNNERS_KEY, *stale_pending))
            pending_count -= len(stale_pending)
            logger.warning(f"Cleaned up {len(stale_pending)} stale pending runners")

        logger.info(
            f"[WARM_POOL] RECONCILE.STATE | "
            f"total={len(pool_items)} | idle={idle_count} | "
            f"leased={leased_count} | pending={pending_count} | "
            f"operation=get_pool_state"
        )

        logger.info(
            f"Pool state: {len(pool_items)} total, "
            f"{idle_count} idle, {leased_count} leased, {pending_count} pending"
        )

        # 2. Get AWS state
        ecs_tasks = await _get_running_ecs_tasks()
        vcpu_info = await _check_vcpu_usage()

        # 3. Get target digest
        target_digest = await _get_target_digest(redis)

        # 4. Check for burst event
        desired_idle = await _calculate_desired_idle(redis)

        # 5. Expire dead tasks
        expired_idle_count, expired_in_use_count = await _expire_dead_tasks(
            pool_items, ecs_tasks
        )

        if expired_idle_count > 0 or expired_in_use_count > 0:
            logger.info(
                f"[WARM_POOL] RECONCILE.EXPIRE | "
                f"expired_idle={expired_idle_count} | "
                f"expired_in_use={expired_in_use_count} | "
                f"reason=dead_tasks"
            )
        total_expired = expired_idle_count + expired_in_use_count

        # 6. Drain mismatched digests
        drained_count = await _drain_mismatched_digests(pool_items, target_digest)

        # 7. Scale pool - INCLUDE pending in calculation
        effective_idle = idle_count + pending_count
        launched_count = await _scale_pool(
            effective_idle - expired_idle_count - drained_count,
            desired_idle,
            vcpu_info,
            target_digest,
        )

        # 8. Update metrics
        if METRICS_ENABLED:
            current_idle_meta = await pool_service.list_idle_meta()
            current_in_use_meta = await pool_service.list_in_use_meta()
            runner_pool_idle.set(len(current_idle_meta))
            runner_pool_leased.set(len(current_in_use_meta))

        elapsed = time.time() - start_time
        logger.info(
            f"Pool reconciliation complete in {elapsed:.2f}s: "
            f"expired={total_expired} (idle={expired_idle_count}, in_use={expired_in_use_count}), "
            f"drained={drained_count}, launched={launched_count}"
        )

    finally:
        # Release lock
        await redis.delete(lock_key)


async def _get_running_ecs_tasks() -> Set[str]:
    """Get set of currently running ECS task ARNs."""
    try:
        ecs_client = boto3.client("ecs", region_name=settings.AWS_ECS_REGION)

        # Use family filter to identify pool tasks
        # All test-runner tasks belong to the pool
        running_tasks = ecs_client.list_tasks(
            cluster=settings.CLUSTER,
            desiredStatus="RUNNING",
            family="test-runner",
        )

        task_arns = running_tasks.get("taskArns", [])
        logger.info(
            f"[POOL_DEBUG] ECS returned {len(task_arns)} running test-runner tasks"
        )

        # Also log all running tasks regardless of family for debugging
        all_tasks = ecs_client.list_tasks(
            cluster=settings.CLUSTER, desiredStatus="RUNNING"
        )
        all_task_arns = all_tasks.get("taskArns", [])
        if len(all_task_arns) != len(task_arns):
            logger.info(
                f"[POOL_DEBUG] Total ECS running tasks: {len(all_task_arns)} "
                f"(test-runner: {len(task_arns)}, other: {len(all_task_arns) - len(task_arns)})"
            )

        return set(task_arns)
    except Exception as e:
        logger.error(f"Failed to list ECS tasks: {e}")
        return set()


async def _check_vcpu_usage() -> Dict[str, float]:
    """Check current vCPU usage and limits."""
    try:
        ecs_client = boto3.client("ecs", region_name=settings.AWS_ECS_REGION)

        # List all running tasks
        running_tasks = ecs_client.list_tasks(
            cluster=settings.CLUSTER, desiredStatus="RUNNING"
        )

        total_vcpus = 0.0
        if running_tasks.get("taskArns"):
            # Get details of all running tasks
            task_details = ecs_client.describe_tasks(
                cluster=settings.CLUSTER, tasks=running_tasks["taskArns"]
            )

            for task in task_details.get("tasks", []):
                cpu = int(task.get("cpu", "0"))
                # Convert CPU units to vCPUs (1024 units = 1 vCPU)
                vcpus = cpu / 1024.0
                total_vcpus += vcpus

        # Get vCPU limit
        vcpu_limit = settings.AWS_VCPU_LIMIT  # Default from settings
        try:
            quotas_client = boto3.client(
                "service-quotas", region_name=settings.AWS_ECS_REGION
            )
            quota_response = quotas_client.get_service_quota(
                ServiceCode="fargate",
                QuotaCode="L-3032A538",  # Fargate On-Demand vCPU quota
            )
            vcpu_limit = quota_response["Quota"]["Value"]
        except Exception:
            pass  # Use default from settings

        return {
            "used": total_vcpus,
            "limit": vcpu_limit,
            "available": vcpu_limit - total_vcpus,
            "usage_percent": (total_vcpus / vcpu_limit * 100)
            if vcpu_limit > 0
            else 100,
        }
    except Exception as e:
        logger.error(f"Failed to check vCPU usage: {e}")
        # Return conservative estimates
        return {
            "used": settings.AWS_VCPU_LIMIT,
            "limit": settings.AWS_VCPU_LIMIT,
            "available": 0,
            "usage_percent": 100,
        }


async def _get_target_digest(redis: aioredis.Redis) -> Optional[str]:
    """Get the target runner digest."""
    # Check for next_runner_digest from CI
    next_digest = await redis.get("next_runner_digest")
    if next_digest:
        return next_digest.decode() if isinstance(next_digest, bytes) else next_digest

    # Fall back to active task definition
    active_task_def = await redis.get("runner:active_task_def")
    if active_task_def:
        # Extract digest from task definition if possible
        # For now, return None to indicate no specific digest requirement
        pass

    return None


async def _calculate_desired_idle(redis: aioredis.Redis) -> int:
    """Calculate desired idle pool size based on burst events and overrides."""
    base_target = settings.POOL_TARGET_IDLE

    # Check for manual override first (from scale_warm_pool API)
    override = await redis.get("pool:target_idle_override")
    if override:
        try:
            override_value = int(override)
            logger.info(f"Using pool target override: {override_value}")
            return int(min(settings.POOL_MAX_IDLE, override_value))
        except ValueError:
            logger.warning(f"Invalid pool target override value: {override}")

    # Check for recent burst events
    # Subscribe to burst events is handled separately via pub/sub
    # For now, check if there was a recent burst indicator
    burst_flag = await redis.get("runner:burst_active")
    if burst_flag:
        # Temporarily increase target
        return int(min(settings.POOL_MAX_IDLE, base_target + 2))

    return int(base_target)


async def _expire_dead_tasks(
    pool_items: List[Tuple[PoolItem, int]], running_tasks: Set[str]
) -> Tuple[int, int]:
    """Remove tasks from pool that are no longer running.

    Returns:
        Tuple of (expired_idle_count, expired_in_use_count)
    """
    expired_idle_count = 0
    expired_in_use_count = 0

    # Log current state for debugging
    logger.info(
        f"[POOL_DEBUG] Checking {len(pool_items)} pool items against {len(running_tasks)} running ECS tasks"
    )

    # Safety check: if we're about to expire more than 50% of the pool, log a warning
    tasks_to_expire = []
    for item, _ in pool_items:
        if item["task_arn"] not in running_tasks:
            tasks_to_expire.append(item["task_arn"])

    if len(tasks_to_expire) > 0:
        expire_percentage = (
            (len(tasks_to_expire) / len(pool_items)) * 100 if pool_items else 0
        )
        logger.warning(
            f"[POOL_DEBUG] About to expire {len(tasks_to_expire)} tasks ({expire_percentage:.1f}% of pool). "
            f"Pool ARNs sample: {[item['task_arn'][-12:] for item, _ in pool_items[:3]]}. "
            f"ECS ARNs sample: {[arn[-12:] for arn in list(running_tasks)[:3]]}"
        )

        # Safety mechanism: if we're about to wipe more than 80% of the pool,
        # only expire a few at a time to prevent total pool wipeout
        if expire_percentage > 80 and len(pool_items) > 5:
            logger.error(
                f"[POOL_SAFETY] Preventing pool wipeout! Would expire {expire_percentage:.1f}% of pool. "
                f"Limiting to 3 expirations per cycle."
            )
            tasks_to_expire = tasks_to_expire[:3]

    for task_arn in tasks_to_expire:
        logger.info(f"Expiring dead task from pool: {task_arn[:12]}")

        # Get session ID for this task before expiring
        expired_session_id = None
        for item, _ in pool_items:
            if item.get("task_arn") == task_arn:
                expired_session_id = item.get("session_id")
                break

        # First check which pool it's in before deleting
        is_idle = False
        is_in_use = False

        # Check idle pool
        idle_meta = await pool_service.list_idle_meta()
        for item in idle_meta:
            if item.get("taskArn") == task_arn:
                is_idle = True
                break

        # Check in-use pool
        if not is_idle:
            in_use_meta = await pool_service.list_in_use_meta()
            for item in in_use_meta:
                if item.get("taskArn") == task_arn:
                    is_in_use = True
                    break

        if await pool_service.retire_by_task_arn(task_arn):
            if is_idle:
                expired_idle_count += 1
                logger.info(
                    f"[POOL_DEBUG] Expired task from idle pool: {task_arn[:12]}"
                )
                if expired_session_id:
                    runner_logger.pool_runner_expired(
                        expired_session_id, "ECS task no longer running (idle)"
                    )
            elif is_in_use:
                expired_in_use_count += 1
                logger.info(
                    f"[POOL_DEBUG] Expired task from in-use pool: {task_arn[:12]}"
                )
                if expired_session_id:
                    runner_logger.pool_runner_expired(
                        expired_session_id, "ECS task no longer running (in-use)"
                    )
            else:
                # Shouldn't happen, but log it
                logger.warning(
                    f"[POOL_DEBUG] Expired task from unknown pool: {task_arn[:12]}"
                )
                if expired_session_id:
                    runner_logger.pool_runner_expired(
                        expired_session_id, "ECS task no longer running (unknown pool)"
                    )

            if METRICS_ENABLED:
                runner_pool_drain_total.inc()

            # Pool cleanup is already handled by retire_by_task_arn above

    return expired_idle_count, expired_in_use_count


async def _drain_mismatched_digests(
    pool_items: List[Tuple[PoolItem, int]],
    target_digest: Optional[str],
) -> int:
    """Drain tasks with mismatched digests."""
    if not target_digest:
        return 0

    drained_count = 0
    batch_limit = settings.POOL_ROLL_OUT_BATCH

    for item, _ in pool_items:
        if drained_count >= batch_limit:
            break

        if item.get("digest") != target_digest and not item.get("leased"):
            logger.info(
                f"Draining task with old digest: {item['task_arn'][:12]} "
                f"(has {item.get('digest', 'none')}, want {target_digest})"
            )

            # Stop the ECS task
            try:
                ecs_client = boto3.client("ecs", region_name=settings.AWS_ECS_REGION)
                ecs_client.stop_task(
                    cluster=settings.CLUSTER,
                    task=item["task_arn"],
                    reason="Digest mismatch - draining for update",
                )

                # Remove from pool
                if await pool_service.retire_by_task_arn(item["task_arn"]):
                    drained_count += 1
                    if METRICS_ENABLED:
                        runner_pool_drain_total.inc()
            except Exception as e:
                logger.error(f"Failed to drain task {item['task_arn']}: {e}")

    return drained_count


async def _scale_pool(
    current_idle: int,
    desired_idle: int,
    vcpu_info: Dict[str, float],
    target_digest: Optional[str],
) -> int:
    """Scale pool up or down towards desired size."""
    launched_count = 0

    # Check if we're below minimum threshold
    if current_idle < settings.POOL_MIN_IDLE:
        # Always maintain minimum pool size regardless of max
        logger.warning(
            f"Pool below minimum ({current_idle} < {settings.POOL_MIN_IDLE}), "
            "forcing scale up to maintain minimum"
        )
        # Force scale to at least minimum
        desired_idle = max(desired_idle, settings.POOL_MIN_IDLE)
    elif current_idle > settings.POOL_MAX_IDLE:
        # Actively remove excess idle runners
        excess_count = current_idle - settings.POOL_MAX_IDLE
        logger.warning(
            f"Pool over max ({current_idle} > {settings.POOL_MAX_IDLE}), "
            f"removing {excess_count} excess runners"
        )

        # Remove excess idle runners using unified connection checker
        removed_count = 0
        try:
            # Import the connection checker and get Redis
            from backend.app.features.worker.connection_checker import ConnectionChecker
            from backend.app.redis_client import get_redis

            redis = await get_redis()
            checker = ConnectionChecker(redis)

            # Get ALL idle runners to evaluate which to remove
            idle_meta = await pool_service.list_idle_meta()

            # Build list with health info for each runner
            runners_to_evaluate = []

            for idx, item in enumerate(idle_meta):
                try:
                    task_arn = item.get("taskArn")
                    session_id = item.get("sessionId")

                    if task_arn and session_id:
                        # Use unified connection checker for health status
                        health = await checker.check_warm_runner_health(session_id)

                        # Priority score: lower = remove first
                        # Dead runners get priority 0
                        # Disconnected runners get priority 1
                        # Connected runners get priority 2 + index (older = lower)
                        if not health["runner_connected"]:
                            priority = 0  # Dead/disconnected - remove first
                        elif not health["healthy"]:
                            priority = 1  # Unhealthy - remove second
                        else:
                            priority = 2 + idx  # Healthy - remove oldest first

                        runners_to_evaluate.append(
                            {
                                "task_arn": task_arn,
                                "session_id": session_id,
                                "health": health,
                                "priority": priority,
                                "index": idx,
                            }
                        )
                except Exception as e:
                    logger.error(f"Failed to parse runner data: {e}")

            # Sort by priority (lower = remove first)
            runners_to_evaluate.sort(key=lambda x: x["priority"])

            # Remove the top N runners
            for runner in runners_to_evaluate[:excess_count]:
                try:
                    # Stop the ECS task
                    ecs_client = boto3.client(
                        "ecs", region_name=settings.AWS_ECS_REGION
                    )
                    health_reason = runner["health"]["reason"]
                    ecs_client.stop_task(
                        cluster=settings.CLUSTER,
                        task=runner["task_arn"],
                        reason=f"Pool over max idle limit ({settings.POOL_MAX_IDLE}), "
                        f"health: {health_reason}",
                    )

                    # Remove from pool
                    await pool_service.retire_by_task_arn(runner["task_arn"])
                    removed_count += 1

                    logger.info(
                        f"[POOL_EXPIRY] Stopped excess idle runner: "
                        f"session={runner['session_id']}, "
                        f"task={runner['task_arn'][:12]}, "
                        f"health={health_reason}, "
                        f"list_position={runner['index']}"
                    )

                    if METRICS_ENABLED:
                        runner_pool_drain_total.inc()

                except Exception as e:
                    logger.error(
                        f"Failed to remove excess runner {runner['session_id']}: {e}"
                    )

            if removed_count > 0:
                logger.info(
                    f"[WARM_POOL] RECONCILE.EXPIRE | "
                    f"expired_idle={removed_count} | expired_in_use=0 | "
                    f"reason=excess_idle (removed {removed_count}/{excess_count} targeted)"
                )
        except Exception as e:
            logger.error(f"Failed to remove excess idle runners: {e}")

        # Don't launch new runners when over max
        return 0

    # Scale up if under target and have capacity
    if current_idle < desired_idle:
        needed = desired_idle - current_idle

        # Check vCPU capacity
        # IMPORTANT: Each test-runner task uses 2048 CPU units = 2 vCPUs
        runner_vcpu = 2.0  # Each runner uses 2.0 vCPU (not 0.5!)
        available_slots = int(vcpu_info["available"] / runner_vcpu)

        if available_slots <= 0:
            logger.warning(
                f"No vCPU capacity for scaling: {vcpu_info['used']:.1f}/{vcpu_info['limit']:.1f} vCPUs used"
            )
            return 0

        to_launch = min(needed, available_slots)
        logger.info(
            f"Scaling up pool: launching {to_launch} tasks "
            f"(current={current_idle}, desired={desired_idle})"
        )

        for _ in range(to_launch):
            try:
                task_info = await _launch_runner_task(target_digest)
                if task_info:
                    # DO NOT add to pool here - runner will add itself after connecting
                    # await pool.push(task_info)  # REMOVED: This was causing runners to be in pool without connections
                    launched_count += 1
                    if METRICS_ENABLED:
                        runner_pool_launch_total.inc()
            except Exception as e:
                logger.error(f"Failed to launch runner: {e}")
                if METRICS_ENABLED:
                    runner_launch_fail_total.inc()
                break  # Stop trying if we hit errors

    return launched_count


async def _launch_runner_task(target_digest: Optional[str]) -> Optional[PoolItem]:
    """Launch a new runner task for the pool."""
    try:
        ecs_client = boto3.client("ecs", region_name=settings.AWS_ECS_REGION)

        # Get current task definition
        task_def = await _get_task_definition()
        if not task_def:
            return None

        # Prepare environment with pool indicators
        # Generate a unique session ID for this pool runner
        import uuid

        session_uuid = str(uuid.uuid4())
        warm_session_id = f"warm-{session_uuid}"
        runner_logger.pool_provision_start(warm_session_id, pool_size=0, target_size=1)

        # Construct the control WebSocket URL for this warm runner
        # Use the backend URL to construct the WebSocket URL
        backend_url = settings.BACKEND_URL
        ws_protocol = "wss" if backend_url.startswith("https") else "ws"
        ws_host = backend_url.replace("https://", "").replace("http://", "")
        control_ws_url = (
            f"{ws_protocol}://{ws_host}/api/v1/ws/control/{warm_session_id}"
        )

        environment = [
            {"name": "RUNNER_MODE", "value": "pool"},
            {"name": "BACKEND_URL", "value": settings.BACKEND_URL},
            {"name": "SKIP_URL_VALIDATION", "value": "true"},
            {"name": "SESSION_ID", "value": warm_session_id},  # Set the session ID
            {
                "name": "CONTROL_WS",
                "value": control_ws_url,
            },  # Add control WebSocket URL
        ]

        logger.info(
            f"[POOL] Launching pool runner with SESSION_ID={warm_session_id}, "
            f"CONTROL_WS={control_ws_url}"
        )

        # Check vCPU capacity before launching
        vcpu_info = await _check_vcpu_usage()
        runner_logger.ecs_task_start(
            warm_session_id,
            settings.CLUSTER,
            task_def,
            vcpu_info["used"],
            vcpu_info["limit"],
        )

        # Launch task
        response = ecs_client.run_task(
            cluster=settings.CLUSTER,
            taskDefinition=task_def,
            launchType="FARGATE",
            networkConfiguration={
                "awsvpcConfiguration": {
                    "subnets": settings.RUNNER_SUBNET_IDS.split(","),
                    "securityGroups": [settings.RUNNER_SECURITY_GROUP_ID],
                    "assignPublicIp": "ENABLED",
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
        )

        if not response.get("tasks"):
            logger.error("No tasks returned from run_task", category=LogCategory.WORKER)
            # Log the full response to understand why
            if response.get("failures"):
                for failure in response["failures"]:
                    logger.error(f"ECS task launch failure: {failure}")
            logger.error(f"Full ECS response: {response}")
            runner_logger.pool_provision_failed(
                warm_session_id, "No tasks returned from ECS"
            )
            return None

        task = response["tasks"][0]
        task_arn = task["taskArn"]

        # Extract task ID from ARN
        # Example: arn:aws:ecs:us-west-1:157466816238:task/keystone-cluster/f72cd0e934ea4594b38d12dea8139fa9
        #          -> f72cd0e934ea4594b38d12dea8139fa9
        task_id = task_arn.split("/")[-1]

        logger.info(
            f"[POOL] Launched task {task_id[:12]} with session {warm_session_id}"
        )
        runner_logger.pool_runner_launched(warm_session_id, task_arn, task_id)

        # Store the mapping between task ARN and session ID
        # Use the global Redis connection pool instead of creating new connections
        from backend.app.redis_client import get_redis

        redis = await get_redis()
        try:
            # Store the session ID mapping (task_id -> session_id)
            await redis.set(
                f"ecs:task:session:{task_id}", warm_session_id, ex=86400
            )  # 24 hours
            # Also store reverse mapping (session_id -> task_arn) for easier lookup
            await redis.set(
                f"ecs:session:task:{warm_session_id}", task_arn, ex=86400
            )  # 24 hours
            logger.info(
                f"[POOL] Stored session mapping: {task_id[:12]} <-> {warm_session_id}"
            )

            # CRITICAL: Set start time and heartbeat to prevent immediate cleanup
            # Must be done BEFORE closing Redis connection!
            current_time = str(time.time())

            # Set start time (required by cleanup logic)
            start_time_key = f"runner:start_time:{warm_session_id}"
            await redis.set(start_time_key, current_time, ex=86400)  # 24 hour expiry
            logger.info(f"[POOL] Set start time for {warm_session_id}")

            # Set initial heartbeat (required by cleanup logic)
            # Use 35 minutes expiry to cover the 30-minute max pool age plus buffer
            heartbeat_key = f"runner:heartbeat:{warm_session_id}"
            await redis.set(heartbeat_key, current_time, ex=2100)  # 35 minute expiry
            logger.info(f"[POOL] Set initial heartbeat for {warm_session_id}")

            # CRITICAL: Create session entry for warm pool runner
            # This prevents the cleanup logic from killing it as "orphaned"
            session_data = {
                "sessionId": warm_session_id,
                "taskArn": task_arn,
                "type": "warm_pool",
                "created": current_time,
                "purpose": "pool",
            }
            await redis.set(
                f"session:{warm_session_id}",
                json.dumps(session_data),
                ex=1800,  # 30 minutes - same as max pool age
            )
            logger.info(f"[POOL] Created session entry for {warm_session_id}")
        finally:
            # Don't close the global connection pool
            pass

        # Wait for task to be running
        await _wait_for_task_running(task_arn)

        # Get public IP
        public_ip = await _get_task_public_ip(task_arn)
        if not public_ip:
            logger.error(f"Failed to get public IP for task {task_arn}")
            runner_logger.ecs_task_failed(
                warm_session_id, "Failed to get public IP", task_arn
            )
            # Stop the task since we can't use it
            ecs_client.stop_task(
                cluster=settings.CLUSTER,
                task=task_arn,
                reason="Failed to get public IP",
            )
            return None

        # Create pool item
        pool_item: PoolItem = {
            "task_arn": task_arn,
            "devtools_url": f"http://{public_ip}:9222",
            "digest": target_digest or "unknown",
            "leased": False,
            "pooled_at": int(datetime.utcnow().timestamp()),
        }

        logger.info(f"Launched pool runner: {task_arn[:12]} at {public_ip}")
        runner_logger.ecs_task_running(warm_session_id, task_arn, public_ip)
        runner_logger.pool_provision_success(warm_session_id, task_id)

        # IMPORTANT: Do NOT add to warm_pool:idle here!
        # The runner will add itself to the pool AFTER it establishes its WebSocket connection.
        # This prevents the race condition where runners are retrieved from the pool before
        # they have a control connection ready.
        logger.info(
            f"[POOL_SYNC] Runner {warm_session_id} launched but NOT added to pool yet - "
            f"waiting for WebSocket connection"
        )

        # Add to pending set to track runners between launch and connection
        pending_data = {
            "session_id": warm_session_id,
            "task_arn": task_arn,
            "launched_at": time.time(),
            "task_id": task_id,
        }

        # Add to pending set
        await redis.sadd(PENDING_RUNNERS_KEY, json.dumps(pending_data))
        logger.info(f"[POOL] Added runner {warm_session_id} to pending set")

        # Set expiry on the pending entry
        await redis.expire(PENDING_RUNNERS_KEY, PENDING_RUNNER_TTL * 2)

        return pool_item

    except Exception as e:
        logger.error(f"Failed to launch runner task: {e}", exc_info=True)
        if "warm_session_id" in locals():
            runner_logger.pool_provision_failed(warm_session_id, str(e))
        return None


async def _get_task_definition() -> Optional[str]:
    """Get the current task definition for runners."""
    # Use the global Redis connection pool instead of creating new connections
    from backend.app.redis_client import get_redis

    try:
        redis = await get_redis()
        # Check for active task definition in Redis
        task_def = await redis.get("runner:active_task_def")
        if task_def:
            return task_def.decode() if isinstance(task_def, bytes) else task_def
    except Exception as e:
        logger.error(f"Failed to get task definition from Redis: {e}")

    # Default to latest revision
    return "test-runner"


async def _wait_for_task_running(task_arn: str, timeout: int = 60) -> bool:
    """Wait for a task to reach RUNNING state."""
    ecs_client = boto3.client("ecs", region_name=settings.AWS_ECS_REGION)
    start_time = time.time()

    while time.time() - start_time < timeout:
        try:
            response = ecs_client.describe_tasks(
                cluster=settings.CLUSTER, tasks=[task_arn]
            )

            if not response.get("tasks"):
                logger.error(f"Task {task_arn} not found")
                return False

            task = response["tasks"][0]
            status = task.get("lastStatus", "")

            if status == "RUNNING":
                return True
            elif status == "STOPPED":
                reason = task.get("stoppedReason", "Unknown")
                logger.error(f"Task {task_arn} stopped: {reason}")
                return False

            await asyncio.sleep(2)
        except Exception as e:
            logger.error(f"Error checking task status: {e}")
            return False

    logger.error(f"Timeout waiting for task {task_arn} to start")
    return False


async def _get_task_public_ip(task_arn: str) -> Optional[str]:
    """Get the public IP address of a Fargate task."""
    try:
        ecs_client = boto3.client("ecs", region_name=settings.AWS_ECS_REGION)
        ec2_client = boto3.client("ec2", region_name=settings.AWS_ECS_REGION)

        # Get task details
        response = ecs_client.describe_tasks(cluster=settings.CLUSTER, tasks=[task_arn])

        if not response.get("tasks"):
            return None

        task = response["tasks"][0]

        # Get ENI from task attachments
        eni_id = None
        for attachment in task.get("attachments", []):
            if attachment.get("type") == "ElasticNetworkInterface":
                for detail in attachment.get("details", []):
                    if detail.get("name") == "networkInterfaceId":
                        eni_id = detail.get("value")
                        break
                if eni_id:
                    break

        if not eni_id:
            logger.error(f"No ENI found for task {task_arn}")
            return None

        # Get public IP from ENI
        response = ec2_client.describe_network_interfaces(NetworkInterfaceIds=[eni_id])

        if response.get("NetworkInterfaces"):
            ni = response["NetworkInterfaces"][0]
            public_ip = ni.get("Association", {}).get("PublicIp")
            return str(public_ip) if public_ip else None

        return None

    except Exception as e:
        logger.error(f"Failed to get public IP for task {task_arn}: {e}")
        return None


# Subscribe to burst events
async def handle_burst_event(event_data: Dict[str, object]) -> None:
    """Handle burst events to temporarily increase pool size."""
    if event_data.get("reconcile"):
        # Trigger immediate reconciliation
        logger.info(
            "Burst event triggered immediate reconciliation",
            category=LogCategory.WORKER,
        )
        await reconcile()
    elif event_data.get("delta"):
        # Set burst flag for next reconciliation
        # Use the global Redis connection pool instead of creating new connections
        from backend.app.redis_client import get_redis

        try:
            redis = await get_redis()
            await redis.set("runner:burst_active", "1", ex=120)  # 2 minute burst mode
            logger.info(f"Burst mode activated with delta={event_data['delta']}")
        except Exception as e:
            logger.error(f"Failed to set burst flag: {e}")
