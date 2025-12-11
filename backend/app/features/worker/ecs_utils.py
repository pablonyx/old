"""
ECS utility functions for aggressive cleanup and state synchronization.
"""

import json
import time
from typing import Any, Dict, Optional

from backend.app.core import settings
from backend.app.core.category_logger import LogCategory, get_logger
from backend.app.features.worker.types import ConnectionType
from backend.app.features.worker.ws_registry import registry
from backend.app.redis_client import get_redis

logger = get_logger(__name__)


def _boto3_client(service_name: str) -> Any:
    """Create boto3 client with proper region."""
    import boto3

    region = settings.AWS_REGION or "us-east-1"
    return boto3.client(service_name, region_name=region)


async def enhanced_sync_pool_with_ecs() -> Dict[str, Any]:
    """
    Aggressively sync Redis state with ECS reality.
    This removes ALL stale Redis entries that don't have corresponding ECS tasks.
    """
    if settings.LOCAL_DEV:
        return {"message": "Local dev mode - no sync needed"}

    logger.info(
        "[ENHANCED SYNC] Starting aggressive pool sync with ECS",
        category=LogCategory.WORKER,
    )

    try:
        # Get ECS client and Redis client
        ecs_client = _boto3_client("ecs")
        redis_client = await get_redis()

        # Get ALL running ECS tasks
        response = ecs_client.list_tasks(
            cluster=settings.CLUSTER or "keystone-cluster", desiredStatus="RUNNING"
        )

        task_arns = response.get("taskArns", [])

        # Build set of truly running session IDs
        actual_running_sessions = set()

        if task_arns:
            task_details = ecs_client.describe_tasks(
                cluster=settings.CLUSTER or "keystone-cluster", tasks=task_arns
            )

            for task in task_details.get("tasks", []):
                # Only process test-runner tasks
                task_def_arn = task.get("taskDefinitionArn", "")
                if "test-runner" not in task_def_arn:
                    continue

                # Extract SESSION_ID from both overrides AND containers
                session_id = None

                # Check overrides first
                overrides = task.get("overrides", {}).get("containerOverrides", [])
                for override in overrides:
                    for env in override.get("environment", []):
                        if env.get("name") == "SESSION_ID" and env.get("value"):
                            session_id = env.get("value")
                            break
                    if session_id:
                        break

                # Also check the actual container configuration
                if not session_id:
                    for container in task.get("containers", []):
                        for env in container.get("environment", []):
                            if env.get("name") == "SESSION_ID" and env.get("value"):
                                session_id = env.get("value")
                                break
                        if session_id:
                            break

                if session_id:
                    actual_running_sessions.add(session_id)
                    logger.info(
                        f"[ENHANCED SYNC] Found running task with session: {session_id}"
                    )

        logger.info(
            f"[ENHANCED SYNC] Found {len(actual_running_sessions)} running ECS sessions"
        )

        # Clean up ALL Redis keys for non-running sessions
        cleaned_keys = 0

        # Pattern 1: session:* keys
        session_keys = await redis_client.keys("session:*")
        for key in session_keys:
            # Skip special keys like session:*:files, session:*:auth_context
            key_str = key.decode() if isinstance(key, bytes) else key
            if ":" in key_str.split("session:", 1)[1]:  # Has additional suffix
                continue

            session_id = key_str.split(":", 1)[1]
            if session_id and session_id not in actual_running_sessions:
                await redis_client.delete(key)
                cleaned_keys += 1
                logger.info(f"[ENHANCED SYNC] Deleted stale session key: {key_str}")

        # Pattern 2: ecs:task:* keys
        ecs_keys = await redis_client.keys("ecs:task:*")
        for key in ecs_keys:
            key_str = key.decode() if isinstance(key, bytes) else key
            session_id = key_str.split(":", 2)[2]
            if session_id and session_id not in actual_running_sessions:
                await redis_client.delete(key)
                cleaned_keys += 1
                logger.info(f"[ENHANCED SYNC] Deleted stale ECS key: {key_str}")

        # Pattern 3: runner:heartbeat:* keys
        heartbeat_keys = await redis_client.keys("runner:heartbeat:*")
        for key in heartbeat_keys:
            key_str = key.decode() if isinstance(key, bytes) else key
            session_id = key_str.split(":", 2)[2]
            if session_id and session_id not in actual_running_sessions:
                await redis_client.delete(key)
                cleaned_keys += 1
                logger.info(f"[ENHANCED SYNC] Deleted stale heartbeat key: {key_str}")

        # Pattern 4: runner:start_time:* keys
        start_time_keys = await redis_client.keys("runner:start_time:*")
        for key in start_time_keys:
            key_str = key.decode() if isinstance(key, bytes) else key
            session_id = key_str.split(":", 2)[2]
            if session_id and session_id not in actual_running_sessions:
                await redis_client.delete(key)
                cleaned_keys += 1
                logger.info(f"[ENHANCED SYNC] Deleted stale start_time key: {key_str}")

        # Clean up warm pool lists
        cleaned_pool_entries = 0

        # Check idle pool
        idle_tasks = await redis_client.lrange("warm_pool:idle", 0, -1)
        valid_idle = []
        for task_json in idle_tasks:
            try:
                task = json.loads(task_json)
                session_id = task.get("sessionId")
                if session_id and session_id in actual_running_sessions:
                    valid_idle.append(task_json)
                else:
                    cleaned_pool_entries += 1
                    logger.info(
                        f"[ENHANCED SYNC] Removing stale idle pool entry: {session_id}"
                    )
            except Exception as e:
                logger.error(f"[ENHANCED SYNC] Error processing idle task: {e}")
                cleaned_pool_entries += 1

        # Remove invalid entries using pool_service methods exclusively
        if cleaned_pool_entries > 0:
            logger.info(
                f"[ENHANCED SYNC] Cleaning {cleaned_pool_entries} stale entries from idle pool"
            )
            from backend.app.features.worker.pool_service import retire_by_task_arn

            # Remove each invalid entry using pool_service exclusively
            for task_json in idle_tasks:
                if task_json not in valid_idle:
                    try:
                        task = json.loads(task_json)
                        task_arn = task.get("taskArn")
                        if task_arn:
                            await retire_by_task_arn(task_arn)
                        else:
                            # If no task ARN, try to retire by session ID
                            session_id = task.get("sessionId")
                            if session_id:
                                from backend.app.features.worker.pool_service import (
                                    retire,
                                )

                                await retire(session_id)
                    except Exception as e:
                        logger.error(f"[ENHANCED SYNC] Error retiring idle entry: {e}")

        # Check in-use pool using pool_service methods exclusively
        in_use_tasks = await redis_client.smembers("warm_pool:in_use")
        for task_json in in_use_tasks:
            try:
                task = json.loads(task_json)
                session_id = task.get("sessionId")
                if session_id and session_id not in actual_running_sessions:
                    from backend.app.features.worker.pool_service import retire

                    await retire(session_id)
                    cleaned_pool_entries += 1
                    logger.info(
                        f"[ENHANCED SYNC] Removing stale in-use pool entry: {session_id}"
                    )
            except Exception as e:
                logger.error(f"[ENHANCED SYNC] Error processing in-use task: {e}")
                try:
                    # For malformed entries, try to retire by task ARN if available
                    task = json.loads(task_json)
                    task_arn = task.get("taskArn")
                    if task_arn:
                        from backend.app.features.worker.pool_service import (
                            retire_by_task_arn,
                        )

                        await retire_by_task_arn(task_arn)
                        cleaned_pool_entries += 1
                except Exception:
                    # Last resort: entry is completely malformed, log and continue
                    logger.warning(
                        f"[ENHANCED SYNC] Skipping malformed in-use entry: {task_json}"
                    )

        logger.info(
            f"[ENHANCED SYNC] Sync complete - cleaned {cleaned_keys} keys and {cleaned_pool_entries} pool entries"
        )

        return {
            "cleaned_keys": cleaned_keys,
            "cleaned_pool_entries": cleaned_pool_entries,
            "running_tasks": len(actual_running_sessions),
            "message": f"Cleaned {cleaned_keys} stale keys and {cleaned_pool_entries} pool entries",
        }

    except Exception as e:
        logger.error(f"[ENHANCED SYNC] Error during sync: {e}")
        return {"error": str(e), "cleaned_keys": 0, "cleaned_pool_entries": 0}


async def check_heartbeat_freshness(session_id: str, max_age: int = 120) -> bool:
    """Check if heartbeat is recent (within max_age seconds)."""
    redis_client = await get_redis()
    heartbeat = await redis_client.get(f"runner:heartbeat:{session_id}")

    if not heartbeat:
        return False

    try:
        last_beat = float(heartbeat)
        return (time.time() - last_beat) < max_age
    except Exception:
        return False


async def check_websocket_connection(session_id: str) -> bool:
    """Check if WebSocket is actually connected."""
    control_conn = await registry.get_connection_info(
        session_id, ConnectionType.CONTROL
    )
    return control_conn is not None


async def aggressive_zombie_cleanup() -> int:
    """
    Multi-factor validation before considering a task active.
    Requires at least 2 positive signals to keep a task alive.
    """
    if settings.LOCAL_DEV:
        return 0

    logger.info(
        "[AGGRESSIVE CLEANUP] Starting zombie task cleanup", category=LogCategory.WORKER
    )

    try:
        ecs_client = _boto3_client("ecs")
        redis_client = await get_redis()

        # Get all running tasks
        response = ecs_client.list_tasks(
            cluster=settings.CLUSTER or "keystone-cluster", desiredStatus="RUNNING"
        )

        task_arns = response.get("taskArns", [])
        if not task_arns:
            logger.info(
                "[AGGRESSIVE CLEANUP] No running tasks found",
                category=LogCategory.WORKER,
            )
            return 0

        # Get task details
        tasks = ecs_client.describe_tasks(
            cluster=settings.CLUSTER or "keystone-cluster", tasks=task_arns
        )

        current_time = time.time()
        stopped = 0
        warm_pool_count = 0
        regular_count = 0

        for task in tasks.get("tasks", []):
            task_arn = task["taskArn"]

            # Only process test-runner tasks
            task_def_arn = task.get("taskDefinitionArn", "")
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

            if not session_id:
                # No session ID = definitely a zombie
                logger.warning(
                    f"[AGGRESSIVE CLEANUP] Task without session ID: {task_arn}"
                )
                try:
                    ecs_client.stop_task(
                        cluster=settings.CLUSTER,
                        task=task_arn,
                        reason="Aggressive cleanup: No session ID",
                    )
                    stopped += 1
                except Exception as e:
                    logger.error(
                        f"[AGGRESSIVE CLEANUP] Failed to stop task {task_arn}: {e}"
                    )
                continue

            # Check if this is a warm pool runner
            is_warm_pool = session_id.startswith("warm-")

            # Count runner types
            if is_warm_pool:
                warm_pool_count += 1
            else:
                regular_count += 1

            # Multi-point validation
            checks = {
                "session_exists": await redis_client.exists(f"session:{session_id}"),
                "heartbeat_fresh": await check_heartbeat_freshness(
                    session_id, max_age=120
                ),
                "websocket_active": await check_websocket_connection(session_id),
                "task_age": False,  # Will calculate below
                "is_warm_pool": is_warm_pool,  # Warm pool runners are special
            }

            # Check task age
            started_at = task.get("startedAt")
            if started_at:
                task_age_seconds = current_time - started_at.timestamp()
                checks["task_age"] = task_age_seconds < 1800  # Less than 30 minutes

            # Special handling for warm pool runners
            if is_warm_pool:
                # Warm pool runners don't maintain WebSocket connections when idle
                # They only need heartbeat and reasonable age
                active_signals = (1 if checks["heartbeat_fresh"] else 0) + (
                    1 if checks["task_age"] else 0
                )
                # Warm pool runners need at least 1 signal (heartbeat OR young age)
                min_signals_required = 1
            else:
                # Regular runners need at least 2 positive signals
                active_signals = sum(
                    [v for k, v in checks.items() if k != "is_warm_pool" and v]
                )
                min_signals_required = 2

            if active_signals < min_signals_required:
                logger.info(
                    f"[AGGRESSIVE CLEANUP] Stopping zombie task {session_id} "
                    f"(warm_pool={is_warm_pool}), signals: {checks}, "
                    f"active_count: {active_signals}, required: {min_signals_required}"
                )
                try:
                    ecs_client.stop_task(
                        cluster=settings.CLUSTER,
                        task=task_arn,
                        reason=f"Aggressive cleanup: Only {active_signals}/{min_signals_required} active signals",
                    )
                    stopped += 1

                    # Clean up Redis keys for this session
                    keys_to_delete = [
                        f"session:{session_id}",
                        f"ecs:task:{session_id}",
                        f"runner:heartbeat:{session_id}",
                        f"runner:start_time:{session_id}",
                    ]
                    await redis_client.delete(*keys_to_delete)

                except Exception as e:
                    logger.error(
                        f"[AGGRESSIVE CLEANUP] Failed to stop task {task_arn}: {e}"
                    )
            else:
                logger.debug(
                    f"[AGGRESSIVE CLEANUP] Keeping active task {session_id} "
                    f"(warm_pool={is_warm_pool}), signals: {checks}, "
                    f"active_count: {active_signals}, required: {min_signals_required}"
                )

        logger.info(
            f"[AGGRESSIVE CLEANUP] Complete - evaluated {warm_pool_count} warm pool "
            f"and {regular_count} regular runners, stopped {stopped} zombie tasks"
        )
        return stopped

    except Exception as e:
        logger.error(f"[AGGRESSIVE CLEANUP] Error during cleanup: {e}")
        return 0


async def get_task_age(task: Dict[str, Any]) -> Optional[float]:
    """Get task age in seconds."""
    started_at = task.get("startedAt")
    if started_at:
        return time.time() - started_at.timestamp()  # type: ignore[no-any-return]
    return None


async def extract_session_id(task: Dict[str, Any]) -> Optional[str]:
    """Extract session ID from task environment variables."""
    # Check overrides first
    overrides = task.get("overrides", {}).get("containerOverrides", [])
    for override in overrides:
        for env in override.get("environment", []):
            if env.get("name") == "SESSION_ID":
                return env.get("value")  # type: ignore[no-any-return]

    # Check containers
    for container in task.get("containers", []):
        for env in container.get("environment", []):
            if env.get("name") == "SESSION_ID":
                return env.get("value")  # type: ignore[no-any-return]

    return None
