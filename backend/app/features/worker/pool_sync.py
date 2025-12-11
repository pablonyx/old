"""
Warm pool synchronization utilities to prevent Redis-Docker desync.
"""

import json
import subprocess
from datetime import datetime
from typing import Dict

import redis.asyncio as redis

from backend.app.core import settings
from backend.app.core.category_logger import LogCategory, get_logger
from backend.app.features.worker import pool_service

# Initialize logger
logger = get_logger(__name__)


async def get_docker_containers() -> Dict[str, bool]:
    """
    Get all Docker containers and their running status.
    Returns dict of container_id (first 12 chars) -> is_running
    """
    # Skip in ECS mode
    if settings.CONTAINER_MODE == "ecs":
        return {}

    try:
        # Get all containers (running and stopped)
        result = subprocess.run(
            ["docker", "ps", "-a", "--format", "{{.ID}}\t{{.Status}}\t{{.Image}}"],
            capture_output=True,
            text=True,
            check=True,
        )

        containers = {}
        for line in result.stdout.strip().split("\n"):
            if line and "runner" in line:
                parts = line.split("\t")
                container_id = parts[0][:12]
                is_running = "Up" in parts[1]
                containers[container_id] = is_running

        return containers
    except subprocess.CalledProcessError as e:
        logger.error(f"Failed to get Docker containers: {e}")
        return {}


async def sync_warm_pool_with_docker() -> Dict[str, int]:
    """
    Synchronize Redis warm pool state with actual Docker containers.
    Returns counts of actions taken.
    """
    # Skip Docker sync in ECS environments
    if settings.CONTAINER_MODE == "ecs":
        logger.info(
            "[POOL SYNC] Skipping Docker sync in ECS mode", category=LogCategory.WORKER
        )
        return {
            "removed_stale_idle": 0,
            "removed_stale_in_use": 0,
            "stopped_untracked": 0,
            "total_valid": 0,
        }

    redis_client = redis.from_url(settings.REDIS_URL)  # type: ignore[no-untyped-call]
    docker_containers = await get_docker_containers()

    stats = {
        "removed_stale_idle": 0,
        "removed_stale_in_use": 0,
        "stopped_untracked": 0,
        "total_valid": 0,
    }

    # 1. Clean up idle pool
    idle_meta = await pool_service.list_idle_meta()
    for entry in idle_meta:
        container_id = entry.get("container_id", "")[:12]
        session_id = entry.get("sessionId")

        # Check if container exists and is running
        if container_id in docker_containers and docker_containers[container_id]:
            stats["total_valid"] += 1
        else:
            stats["removed_stale_idle"] += 1
            logger.info(
                f"[POOL SYNC] Marking stale idle runner for removal: {session_id}"
            )
            if session_id:
                await pool_service.retire(session_id)
                logger.info(
                    "[POOL SYNC] Removed stale entry from idle pool",
                    category=LogCategory.WORKER,
                )

    # 2. Clean up in-use pool
    in_use_meta = await pool_service.list_in_use_meta()
    for entry in in_use_meta:
        container_id = entry.get("container_id", "")[:12]
        session_id = entry.get("sessionId")

        if container_id not in docker_containers or not docker_containers[container_id]:
            stats["removed_stale_in_use"] += 1
            logger.info(f"[POOL SYNC] Removing stale in-use runner: {session_id}")
            if session_id:
                await pool_service.retire(session_id)
        else:
            stats["total_valid"] += 1

    # 3. Stop untracked containers
    tracked_containers = set()

    # Collect all tracked container IDs from warm pools
    idle_meta = await pool_service.list_idle_meta()
    for entry in idle_meta:
        tracked_containers.add(entry.get("container_id", "")[:12])

    in_use_meta = await pool_service.list_in_use_meta()
    for entry in in_use_meta:
        tracked_containers.add(entry.get("container_id", "")[:12])

    # IMPORTANT: Also collect container IDs from regular sessions
    # These might be non-warm sessions or sessions in transition
    for key in await redis_client.keys("session:*"):
        if not key.startswith(b"session:") or b":" in key[8:]:
            continue  # Skip non-session keys
        session_data = await redis_client.get(key)
        if session_data:
            try:
                session = json.loads(session_data)
                container_id = session.get("container_id", "")[:12]
                if container_id:
                    tracked_containers.add(container_id)
            except json.JSONDecodeError:
                pass

    # Stop containers not in Redis (but with a grace period)
    for container_id, is_running in docker_containers.items():
        if is_running and container_id not in tracked_containers:
            # Check container age before stopping - give it at least 2 minutes
            try:
                result = subprocess.run(
                    [
                        "docker",
                        "inspect",
                        container_id,
                        "--format",
                        "{{.State.StartedAt}}",
                    ],
                    capture_output=True,
                    text=True,
                    check=True,
                )
                import dateutil.parser  # type: ignore

                started_at = dateutil.parser.parse(result.stdout.strip())
                age_seconds = (
                    datetime.utcnow().replace(tzinfo=started_at.tzinfo) - started_at
                ).total_seconds()

                if age_seconds < 120:  # Less than 2 minutes old
                    logger.info(
                        f"[POOL SYNC] Skipping young container {container_id} (age: {age_seconds:.0f}s)"
                    )
                    continue

                subprocess.run(["docker", "stop", container_id], check=True)
                stats["stopped_untracked"] += 1
                logger.info(
                    f"[POOL SYNC] Stopped untracked container: {container_id} (age: {age_seconds:.0f}s)"
                )
            except (subprocess.CalledProcessError, Exception) as e:
                logger.error(
                    f"[POOL SYNC] Error checking/stopping container {container_id}: {e}"
                )

    await redis_client.aclose()
    return stats


async def enforce_pool_limit(max_total: int = 10) -> int:
    """
    Enforce a maximum total pool size to prevent unbounded growth.
    Returns number of runners removed.
    """
    redis_client = redis.from_url(settings.REDIS_URL)  # type: ignore[no-untyped-call]

    idle_meta = await pool_service.list_idle_meta()
    in_use_meta = await pool_service.list_in_use_meta()
    idle_count = len(idle_meta)
    in_use_count = len(in_use_meta)
    total = idle_count + in_use_count

    removed = 0
    if total > max_total:
        # Remove excess from idle pool first
        excess = total - max_total
        logger.warning(
            f"[POOL LIMIT] Pool size {total} exceeds limit {max_total}, removing {excess} runners"
        )

        # Get all idle entries first
        idle_meta = await pool_service.list_idle_meta()

        logger.info(
            f"[POOL LIMIT] Current idle pool has {len(idle_meta)} entries, need to remove {excess}"
        )

        # Remove excess entries starting from the oldest (front of list)
        entries_to_remove = []
        session_ids_to_remove = set()
        for i in range(min(excess, len(idle_meta))):
            entry = idle_meta[i]
            entries_to_remove.append(entry)
            session_id = entry.get("sessionId", "unknown")
            if session_id in session_ids_to_remove:
                logger.warning(
                    f"[POOL LIMIT] DUPLICATE DETECTED: {session_id} appears multiple times in removal list!"
                )
            session_ids_to_remove.add(session_id)

        logger.info(
            f"[POOL LIMIT] Will remove {len(entries_to_remove)} entries with {len(session_ids_to_remove)} unique sessions"
        )

        # Now remove them and stop containers
        for entry in entries_to_remove:
            try:
                session_id = entry.get("sessionId")

                # Remove from pool using pool_service
                if session_id:
                    await pool_service.retire(session_id)
                    removed += 1
                    logger.info(
                        f"[POOL LIMIT] Successfully removed {session_id} from pool"
                    )

                    # In ECS mode, stop the task
                    if settings.CONTAINER_MODE == "ecs" and session_id:
                        task_arn_key = f"ecs:session:task:{session_id}"
                        task_arn = await redis_client.get(task_arn_key)

                        if task_arn:
                            try:
                                import boto3

                                ecs = boto3.client(
                                    "ecs", region_name=settings.AWS_REGION
                                )
                                ecs.stop_task(
                                    cluster=settings.CLUSTER,
                                    task=task_arn,
                                    reason="Pool limit enforced",
                                )
                                # Clean up Redis keys
                                await redis_client.delete(task_arn_key)
                                await redis_client.delete(f"session:{session_id}")
                                await redis_client.delete(
                                    f"runner:heartbeat:{session_id}"
                                )
                                logger.info(f"[POOL LIMIT] Stopped ECS task {task_arn}")
                            except Exception as e:
                                logger.error(f"Failed to stop ECS task: {e}")

                    # In docker mode, stop container
                    elif settings.CONTAINER_MODE == "docker":
                        container_id = entry.get("container_id")
                        if container_id:
                            try:
                                subprocess.run(
                                    ["docker", "stop", container_id], check=True
                                )
                                subprocess.run(
                                    ["docker", "rm", container_id], check=False
                                )
                            except Exception as e:
                                logger.error(f"Failed to stop container: {e}")

                    logger.info(f"[POOL LIMIT] Removed runner {session_id} from pool")

            except Exception as e:
                logger.error(f"Error removing runner from pool: {e}")

    await redis_client.aclose()
    return removed
