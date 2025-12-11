"""
Simple startup tasks for the API server
"""
import json

import boto3
import structlog

logger = structlog.get_logger()


async def validate_warm_pool_on_startup() -> None:
    """
    On API startup, clean up all warm pool runners.

    When the API server restarts, all WebSocket connections are lost,
    making existing warm pool runners unusable. The simplest solution
    is to stop all warm pool tasks and clear Redis, allowing the pool
    manager to create fresh runners with active connections.
    """
    try:
        from backend.app.redis_client import get_redis

        r = await get_redis()
        ecs = boto3.client("ecs", region_name="us-west-1")

        logger.info("Cleaning up all warm pool runners on startup...")

        # Step 1: Get all warm pool runners from Redis
        idle_runners = await r.lrange("warm_pool:idle", 0, -1)
        in_use_runners = await r.smembers("warm_pool:in_use")

        # Parse to get session IDs
        all_session_ids = set()
        for runner_json in idle_runners:
            try:
                runner = json.loads(runner_json)
                session_id = runner.get("sessionId")
                if session_id and session_id.startswith("warm-"):
                    all_session_ids.add(session_id)
            except Exception:
                pass

        for runner_json in in_use_runners:
            try:
                runner = json.loads(runner_json)
                session_id = runner.get("sessionId")
                if session_id and session_id.startswith("warm-"):
                    all_session_ids.add(session_id)
            except Exception:
                pass

        logger.info(
            f"Found {len(all_session_ids)} warm pool runners in Redis to clean up"
        )

        # Step 2: Find and stop all warm pool ECS tasks
        stopped_count = 0
        try:
            response = ecs.list_tasks(
                cluster="keystone-cluster",
                family="test-runner",
                desiredStatus="RUNNING",
            )
            task_arns = response.get("taskArns", [])

            if task_arns:
                # Describe tasks in batches
                for i in range(0, len(task_arns), 100):
                    batch = task_arns[i : i + 100]
                    described = ecs.describe_tasks(
                        cluster="keystone-cluster", tasks=batch
                    )

                    for task in described.get("tasks", []):
                        # Check if this is a warm pool task
                        session_id = None

                        # Check overrides
                        for override in task.get("overrides", {}).get(
                            "containerOverrides", []
                        ):
                            for env in override.get("environment", []):
                                if env.get("name") == "SESSION_ID":
                                    value = env.get("value", "")
                                    if value.startswith("warm-"):
                                        session_id = value
                                        break
                            if session_id:
                                break

                        # Stop the warm pool task
                        if session_id:
                            try:
                                ecs.stop_task(
                                    cluster="keystone-cluster",
                                    task=task["taskArn"],
                                    reason="API server restart - cleaning warm pool",
                                )
                                stopped_count += 1
                                logger.info(f"Stopped warm pool task {session_id}")
                            except Exception as e:
                                logger.error(f"Failed to stop task {session_id}: {e}")

        except Exception as e:
            logger.error(f"Error listing/stopping ECS tasks: {e}")

        # Step 3: Clear all Redis pool data
        cleared_count = 0

        # Clear the lists/sets
        if idle_runners:
            cleared_count += await r.delete("warm_pool:idle")
        if in_use_runners:
            cleared_count += await r.delete("warm_pool:in_use")

        # Clear the sorted set
        ecs_pool_size = await r.zcard("ecs:pool")
        if ecs_pool_size > 0:
            await r.delete("ecs:pool")
            cleared_count += 1

        # Clear associated keys for each session
        for session_id in all_session_ids:
            keys_to_delete = [
                f"session:{session_id}",
                f"runner:heartbeat:{session_id}",
                f"runner:start_time:{session_id}",
                f"ecs:session:task:{session_id}",
                f"ws:registry:{session_id}:control",
                f"ws:registry:{session_id}:steps",
            ]
            for key in keys_to_delete:
                if await r.exists(key):
                    await r.delete(key)

        logger.info(
            "Warm pool cleanup complete",
            stopped_ecs_tasks=stopped_count,
            cleared_redis_pools=cleared_count,
            total_sessions_cleaned=len(all_session_ids),
        )

    except Exception as e:
        logger.exception("Error validating warm pool on startup", error=str(e))
        # Don't fail startup if validation fails
