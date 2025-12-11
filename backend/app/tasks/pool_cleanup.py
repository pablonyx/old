"""
Simple pool cleanup task that runs periodically to remove zombie runners
"""
import asyncio
import json
import time
from typing import Any, Set

import structlog
from celery import shared_task

from backend.app.features.worker import pool_service

logger = structlog.get_logger()


# Allow a short window for runners that have started and are heartbeating
# but haven't yet established the control WebSocket to avoid premature culling.
IDLE_WS_GRACE_SECONDS = 90


@shared_task(name="pool_cleanup")
def cleanup_zombie_runners() -> dict[str, Any]:
    """
    Clean up zombie runners from the warm pool using unified connection checking.

    Returns dict with cleanup statistics.
    """
    # Create a new event loop for this task
    loop = asyncio.new_event_loop()
    asyncio.set_event_loop(loop)
    try:
        result = loop.run_until_complete(_cleanup_zombie_runners_async())
        return result
    except Exception as e:
        logger.error("Error during pool cleanup", error=str(e))
        return {
            "idle_cleaned": 0,
            "in_use_cleaned": 0,
            "total_checked": 0,
            "orphaned_recovered": 0,
            "error": str(e),
        }
    finally:
        # Ensure all tasks are complete before closing the loop
        try:
            # Cancel any remaining tasks
            pending = asyncio.all_tasks(loop)
            for task in pending:
                task.cancel()

            # Wait for all tasks to complete cancellation
            if pending:
                loop.run_until_complete(
                    asyncio.gather(*pending, return_exceptions=True)
                )
        except Exception:
            pass  # Ignore cleanup errors

        # Now it's safe to close the loop
        try:
            loop.close()
        except Exception:
            pass  # Ignore close errors

        asyncio.set_event_loop(None)


async def _cleanup_zombie_runners_async() -> dict[str, Any]:
    """
    Async implementation of cleanup using unified connection checker.
    """
    from backend.app.features.worker.connection_checker import ConnectionChecker
    from backend.app.redis_client import create_redis_client

    # Create fresh Redis client for this event loop
    # Do NOT use get_redis() singleton as it may have connections from other event loops
    redis = await create_redis_client()

    # Create fresh ConnectionChecker instance with the new Redis client
    # Do NOT use get_connection_checker() singleton
    checker = ConnectionChecker(redis)
    time.time()

    stats = {
        "idle_cleaned": 0,
        "in_use_cleaned": 0,
        "total_checked": 0,
        "orphaned_recovered": 0,
    }

    try:
        # Check idle pool - centralized listing
        idle_meta = await pool_service.list_idle_meta()
        idle_runners = [json.dumps(m) for m in idle_meta]
        for runner_id in idle_runners:
            stats["total_checked"] += 1

            # Extract sessionId from JSON metadata
            try:
                runner_data = json.loads(runner_id)
                session_id = runner_data.get("sessionId", runner_id)
            except (json.JSONDecodeError, TypeError):
                session_id = runner_id

            # Use unified connection checker
            health = await checker.check_warm_runner_health(session_id)

            if not health["healthy"] and not health["runner_connected"]:
                # Grace period: if heartbeat is fresh, allow time for control WS to connect
                try:
                    heartbeat_key = f"runner:heartbeat:{session_id}"
                    last_heartbeat = await redis.get(heartbeat_key)
                    if last_heartbeat is not None:
                        age = time.time() - float(last_heartbeat)
                        if age <= IDLE_WS_GRACE_SECONDS:
                            logger.info(
                                "Idle runner within heartbeat grace; skipping retire",
                                session_id=session_id,
                                age=f"{age:.1f}s",
                                grace=f"{IDLE_WS_GRACE_SECONDS}s",
                            )
                            continue
                except Exception:
                    # If heartbeat parsing fails, proceed with normal retire logic
                    pass

                # Runner is truly disconnected - retire from pool
                await pool_service.retire(session_id)
                stats["idle_cleaned"] += 1

                # Extract task ARN for ECS cleanup
                task_arn = None
                try:
                    runner_data = json.loads(runner_id)
                    task_arn = runner_data.get("taskArn", "")
                except (json.JSONDecodeError, TypeError):
                    pass

                # Stop the ECS task for truly dead runners
                if task_arn and session_id.startswith("warm-"):
                    try:
                        import boto3

                        from backend.app.core import settings

                        ecs_client = boto3.client(
                            "ecs", region_name=settings.AWS_ECS_REGION
                        )
                        ecs_client.stop_task(
                            cluster=settings.CLUSTER,
                            task=task_arn,
                            reason=f"Pool cleanup - {health['reason']}",
                        )
                        logger.info(
                            "Stopped ECS task for disconnected idle runner",
                            session_id=session_id,
                            task_arn=task_arn[:12],
                            reason=health["reason"],
                        )
                    except Exception as e:
                        logger.error(
                            "Failed to stop ECS task",
                            session_id=session_id,
                            error=str(e),
                        )

                logger.info(
                    "Removed idle runner", runner_id=session_id, reason=health["reason"]
                )

        # Check in-use pool using centralized listing
        in_use_meta = await pool_service.list_in_use_meta()
        in_use_runners: Set[str] = {json.dumps(m) for m in in_use_meta}
        for runner_id in in_use_runners:
            stats["total_checked"] += 1

            # Extract sessionId from JSON metadata
            try:
                runner_data = json.loads(runner_id)
                warm_runner_id = runner_data.get(
                    "warm_runner_id", runner_data.get("sessionId", runner_id)
                )
                consumer_session_id = runner_data.get("sessionId", runner_id)
            except (json.JSONDecodeError, TypeError):
                warm_runner_id = runner_id
                consumer_session_id = runner_id

            # Use unified connection checker for comprehensive health check
            health = await checker.check_warm_runner_health(
                warm_runner_id, consumer_session_id
            )

            if health["is_orphaned"]:
                # Runner is orphaned - Studio disconnected but runner alive
                # Return it to idle pool for reuse
                await pool_service.release_by_warm_id(warm_runner_id)
                stats["orphaned_recovered"] += 1

                try:
                    # Send reset command to runner to clean up its state
                    # This will navigate to about:blank and clear any session data
                    # Note: We can't use ws_router.send_message here because it requires
                    # the WebSocket connection which is in a different process.
                    # Instead, we'll queue a message for the runner to pick up
                    reset_message = {
                        "type": "reset_session",
                        "timestamp": time.time(),
                        "reason": "orphaned_recovery",
                    }

                    # Queue the reset message in Redis for the runner to pick up
                    message_key = f"ws:message_queue:{warm_runner_id}:control"
                    await redis.rpush(message_key, json.dumps(reset_message))
                    await redis.expire(message_key, 60)  # Expire after 1 minute

                    logger.info(
                        "Queued reset command for orphaned runner",
                        warm_runner_id=warm_runner_id,
                    )

                    # The release_by_warm_id call above already handles moving back to idle
                    logger.info(
                        "Recovered orphaned runner to idle pool",
                        warm_runner_id=warm_runner_id,
                        consumer_session_id=consumer_session_id,
                        reason=health["reason"],
                    )
                except Exception as e:
                    logger.error(
                        "Failed to queue reset command for orphaned runner",
                        warm_runner_id=warm_runner_id,
                        error=str(e),
                    )

            elif not health["healthy"] and not health["runner_connected"]:
                # Runner is truly dead - remove it completely
                await pool_service.retire(warm_runner_id)
                stats["in_use_cleaned"] += 1

                # Extract task ARN for ECS cleanup
                task_arn = None
                try:
                    runner_data = json.loads(runner_id)
                    task_arn = runner_data.get("taskArn", "")
                except (json.JSONDecodeError, TypeError):
                    runner_data = {}

                # Stop the ECS task for dead runners
                if task_arn and warm_runner_id.startswith("warm-"):
                    try:
                        import boto3

                        from backend.app.core import settings

                        ecs_client = boto3.client(
                            "ecs", region_name=settings.AWS_ECS_REGION
                        )
                        ecs_client.stop_task(
                            cluster=settings.CLUSTER,
                            task=task_arn,
                            reason=f"Pool cleanup - {health['reason']}",
                        )
                        logger.warning(
                            "Stopped ECS task for dead in-use runner",
                            warm_runner_id=warm_runner_id,
                            task_arn=task_arn[:12],
                            reason=health["reason"],
                        )
                    except Exception as e:
                        logger.error(
                            "Failed to stop ECS task",
                            warm_runner_id=warm_runner_id,
                            error=str(e),
                        )

                logger.warning(
                    "Removed dead in-use runner",
                    warm_runner_id=warm_runner_id,
                    consumer_session_id=consumer_session_id,
                    reason=health["reason"],
                )

        if (
            stats["idle_cleaned"] > 0
            or stats["in_use_cleaned"] > 0
            or stats["orphaned_recovered"] > 0
        ):
            logger.info(
                "Pool cleanup completed",
                idle_cleaned=stats["idle_cleaned"],
                in_use_cleaned=stats["in_use_cleaned"],
                orphaned_recovered=stats["orphaned_recovered"],
                total_checked=stats["total_checked"],
            )

        return stats

    except Exception as e:
        logger.exception("Error during pool cleanup", error=str(e))
        raise
    finally:
        # Clean up the Redis connection we created
        try:
            await redis.aclose()
        except Exception:
            pass  # Ignore cleanup errors
