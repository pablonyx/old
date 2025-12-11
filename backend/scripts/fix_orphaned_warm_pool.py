#!/usr/bin/env python3
"""
Fix orphaned warm pool runners after API server restart.

When the API server restarts, warm pool runners lose their WebSocket connections
and become orphaned. This script identifies and stops these orphaned runners,
allowing the pool manager to create fresh ones with active connections.
"""

import asyncio
import json
import logging
from typing import Any, Dict, List, Set

import boto3
import redis.asyncio as aioredis

# Configure logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

# Configuration
REDIS_URL = "redis://redis:6379"
AWS_REGION = "us-west-1"
ECS_CLUSTER = "keystone-cluster"


async def get_redis_warm_pool_sessions() -> Set[str]:
    """Get all warm pool session IDs from Redis."""
    redis = await aioredis.from_url(REDIS_URL, decode_responses=True)  # type: ignore[no-untyped-call]

    try:
        # Check warm_pool:idle list
        idle_tasks = await redis.lrange("warm_pool:idle", 0, -1)
        idle_sessions = set()
        for task_json in idle_tasks:
            try:
                task = json.loads(task_json)
                session_id = task.get("sessionId")
                if session_id:
                    idle_sessions.add(session_id)
            except Exception as e:
                logger.error(f"Error parsing idle task: {e}")

        # Check warm_pool:in_use set
        in_use_tasks = await redis.smembers("warm_pool:in_use")
        in_use_sessions = set()
        for task_json in in_use_tasks:
            try:
                task = json.loads(task_json)
                session_id = task.get("sessionId")
                if session_id:
                    in_use_sessions.add(session_id)
            except Exception as e:
                logger.error(f"Error parsing in-use task: {e}")

        all_sessions = idle_sessions | in_use_sessions
        logger.info(f"Found {len(all_sessions)} warm pool sessions in Redis")
        return all_sessions

    finally:
        await redis.close()


async def get_connected_sessions() -> Set[str]:
    """Get all sessions with active WebSocket connections."""
    redis = await aioredis.from_url(REDIS_URL, decode_responses=True)  # type: ignore[no-untyped-call]

    try:
        # Check for WebSocket registry entries
        ws_keys = await redis.keys("ws:registry:*:control")
        connected_sessions = set()

        for key in ws_keys:
            # Extract session ID from key
            parts = key.split(":")
            if len(parts) >= 3:
                session_id = parts[2]
                if session_id.startswith("warm-"):
                    connected_sessions.add(session_id)

        logger.info(f"Found {len(connected_sessions)} connected warm pool sessions")
        return connected_sessions

    finally:
        await redis.close()


def get_ecs_warm_pool_tasks() -> List[Dict[str, Any]]:
    """Get all running warm pool tasks from ECS."""
    ecs_client = boto3.client("ecs", region_name=AWS_REGION)

    # List all running test-runner tasks
    response = ecs_client.list_tasks(
        cluster=ECS_CLUSTER, family="test-runner", desiredStatus="RUNNING"
    )

    task_arns = response.get("taskArns", [])
    if not task_arns:
        logger.info("No running test-runner tasks found")
        return []

    # Get task details
    tasks_response = ecs_client.describe_tasks(cluster=ECS_CLUSTER, tasks=task_arns)

    warm_pool_tasks = []
    for task in tasks_response.get("tasks", []):
        # Extract SESSION_ID from environment
        session_id = None

        # Check overrides first
        overrides = task.get("overrides", {}).get("containerOverrides", [])
        for override in overrides:
            for env in override.get("environment", []):
                if env.get("name") == "SESSION_ID" and env.get("value", "").startswith(
                    "warm-"
                ):
                    session_id = env.get("value")
                    break
            if session_id:
                break

        # Also check containers
        if not session_id:
            for container in task.get("containers", []):
                for env in container.get("environment", []):
                    if env.get("name") == "SESSION_ID" and env.get(
                        "value", ""
                    ).startswith("warm-"):
                        session_id = env.get("value")
                        break
                if session_id:
                    break

        if session_id:
            warm_pool_tasks.append(
                {
                    "task_arn": task["taskArn"],
                    "session_id": session_id,
                    "started_at": task.get("startedAt"),
                }
            )

    logger.info(f"Found {len(warm_pool_tasks)} warm pool tasks in ECS")
    return warm_pool_tasks


async def stop_orphaned_tasks(orphaned_tasks: List[Dict[str, Any]]) -> int:
    """Stop orphaned ECS tasks."""
    if not orphaned_tasks:
        logger.info("No orphaned tasks to stop")
        return 0

    ecs_client = boto3.client("ecs", region_name=AWS_REGION)
    stopped_count = 0

    for task in orphaned_tasks:
        try:
            logger.info(
                f"Stopping orphaned task {task['session_id']} ({task['task_arn'][-12:]})"
            )
            ecs_client.stop_task(
                cluster=ECS_CLUSTER,
                task=task["task_arn"],
                reason="Orphaned warm pool runner - no WebSocket connection after API restart",
            )
            stopped_count += 1
        except Exception as e:
            logger.error(f"Failed to stop task {task['task_arn']}: {e}")

    return stopped_count


async def clean_redis_entries(orphaned_sessions: Set[str]) -> None:
    """Clean up Redis entries for orphaned sessions."""
    if not orphaned_sessions:
        return

    redis = await aioredis.from_url(REDIS_URL, decode_responses=True)  # type: ignore[no-untyped-call]

    try:
        for session_id in orphaned_sessions:
            # Prefer centralized pool service to remove from pools
            try:
                from backend.app.features.worker.pool_service import retire

                await retire(session_id)
                logger.info(f"Retired {session_id} from warm pool via pool_service")
            except Exception as e:
                logger.error(f"Error retiring session via pool_service: {e}")

            # Clean up other Redis keys
            keys_to_delete = [
                f"session:{session_id}",
                f"runner:heartbeat:{session_id}",
                f"runner:start_time:{session_id}",
                f"ecs:session:task:{session_id}",
            ]

            for key in keys_to_delete:
                if await redis.exists(key):
                    await redis.delete(key)
                    logger.debug(f"Deleted Redis key: {key}")

    finally:
        await redis.close()


async def main() -> None:
    """Main function to fix orphaned warm pool runners."""
    logger.info("Starting orphaned warm pool fix...")

    # Step 1: Get warm pool sessions from Redis
    redis_sessions = await get_redis_warm_pool_sessions()

    # Step 2: Get connected sessions
    connected_sessions = await get_connected_sessions()

    # Step 3: Get ECS warm pool tasks
    ecs_tasks = get_ecs_warm_pool_tasks()
    ecs_sessions = {task["session_id"] for task in ecs_tasks}

    # Step 4: Identify orphaned sessions
    # These are sessions that exist in Redis or ECS but have no WebSocket connection
    orphaned_in_redis = redis_sessions - connected_sessions
    orphaned_in_ecs = ecs_sessions - connected_sessions
    all_orphaned = orphaned_in_redis | orphaned_in_ecs

    logger.info("\nOrphaned sessions summary:")
    logger.info(f"  - In Redis but not connected: {len(orphaned_in_redis)}")
    logger.info(f"  - In ECS but not connected: {len(orphaned_in_ecs)}")
    logger.info(f"  - Total orphaned: {len(all_orphaned)}")

    if not all_orphaned:
        logger.info("\nNo orphaned warm pool runners found!")
        return

    # Step 5: Stop orphaned ECS tasks
    orphaned_tasks = [task for task in ecs_tasks if task["session_id"] in all_orphaned]
    stopped_count = await stop_orphaned_tasks(orphaned_tasks)

    # Step 6: Clean up Redis entries
    await clean_redis_entries(all_orphaned)

    logger.info("\nCleanup complete:")
    logger.info(f"  - Stopped {stopped_count} ECS tasks")
    logger.info(f"  - Cleaned {len(all_orphaned)} Redis entries")
    logger.info("\nThe pool manager will automatically create new warm pool runners.")


if __name__ == "__main__":
    asyncio.run(main())
