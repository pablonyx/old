"""
Scheduled ECS cleanup tasks for maintaining vCPU capacity.
"""

import logging
from typing import Any, Dict

from celery import shared_task

from backend.app.core.async_utils import run_async_in_sync
from backend.app.core.config import settings
from backend.app.features.worker.capacity_monitor import capacity_monitor
from backend.app.features.worker.dynamic_pool import dynamic_pool_manager
from backend.app.features.worker.ecs_utils import (
    aggressive_zombie_cleanup,
    enhanced_sync_pool_with_ecs,
)

logger = logging.getLogger("ecs_cleanup")


@shared_task(queue="maintenance")
def cleanup_zombie_tasks() -> Dict[str, Any]:
    """
    Periodic task to clean up zombie ECS tasks.
    Runs every 5 minutes to prevent vCPU exhaustion.
    """
    if settings.LOCAL_DEV:
        logger.info("Skipping ECS cleanup in local dev mode")
        return {"status": "skipped", "reason": "local_dev"}

    logger.info("Starting periodic zombie cleanup")

    try:
        # Run aggressive zombie cleanup
        stopped = run_async_in_sync(aggressive_zombie_cleanup())

        logger.info(f"Periodic cleanup stopped {stopped} zombie tasks")

        return {
            "status": "success",
            "stopped_tasks": stopped,
        }

    except Exception as e:
        logger.error(f"Error in periodic zombie cleanup: {e}")
        return {
            "status": "error",
            "error": str(e),
        }


@shared_task(queue="maintenance")
def sync_redis_with_ecs() -> Dict[str, Any]:
    """
    Periodic task to sync Redis state with ECS reality.
    Runs every 5 minutes to clean up stale Redis entries.
    """
    if settings.LOCAL_DEV:
        logger.info("Skipping ECS sync in local dev mode")
        return {"status": "skipped", "reason": "local_dev"}

    logger.info("Starting periodic Redis-ECS sync")

    try:
        # Run enhanced sync
        result = run_async_in_sync(enhanced_sync_pool_with_ecs())

        logger.info(
            f"Periodic sync cleaned {result.get('cleaned_keys', 0)} keys "
            f"and {result.get('cleaned_pool_entries', 0)} pool entries"
        )

        return result  # type: ignore[no-any-return]

    except Exception as e:
        logger.error(f"Error in periodic Redis-ECS sync: {e}")
        return {
            "status": "error",
            "error": str(e),
        }


@shared_task(queue="maintenance")
def monitor_capacity() -> Dict[str, Any]:
    """
    Periodic task to monitor vCPU capacity and take action if needed.
    Runs every 2 minutes for proactive capacity management.
    """
    if settings.LOCAL_DEV:
        logger.info("Skipping capacity monitoring in local dev mode")
        return {"status": "skipped", "reason": "local_dev"}

    logger.info("Running capacity monitor check")

    try:
        # Monitor and alert
        result = run_async_in_sync(capacity_monitor.monitor_and_alert())

        logger.info(f"Capacity monitor result: {result}")

        return result  # type: ignore[no-any-return]

    except Exception as e:
        logger.error(f"Error in capacity monitoring: {e}")
        return {
            "status": "error",
            "error": str(e),
        }


@shared_task(queue="maintenance")
def adjust_warm_pool() -> Dict[str, Any]:
    """
    Periodic task to adjust warm pool size based on usage.
    Runs every 5 minutes to optimize pool size.
    """
    if settings.LOCAL_DEV:
        logger.info("Skipping warm pool adjustment in local dev mode")
        return {"status": "skipped", "reason": "local_dev"}

    logger.info("Adjusting warm pool size")

    try:
        # Adjust pool
        result = run_async_in_sync(dynamic_pool_manager.adjust_pool_size())

        logger.info(f"Warm pool adjustment result: {result}")

        return result  # type: ignore[no-any-return]

    except Exception as e:
        logger.error(f"Error adjusting warm pool: {e}")
        return {
            "status": "error",
            "error": str(e),
        }


@shared_task(queue="maintenance")
def emergency_capacity_cleanup() -> Dict[str, Any]:
    """
    Emergency cleanup task that can be triggered manually.
    Performs all cleanup operations aggressively.
    """
    if settings.LOCAL_DEV:
        logger.info("Skipping emergency cleanup in local dev mode")
        return {"status": "skipped", "reason": "local_dev"}

    logger.warning("Running EMERGENCY capacity cleanup")

    results = {}

    try:
        # 1. Stop all warm pool tasks
        from backend.app.features.worker.capacity_monitor import CapacityMonitor

        monitor = CapacityMonitor()
        stopped_pool = run_async_in_sync(monitor._stop_all_warm_pool_tasks())
        results["stopped_pool_tasks"] = stopped_pool
        logger.info(f"Emergency: Stopped {stopped_pool} warm pool tasks")

    except Exception as e:
        logger.error(f"Error stopping warm pool: {e}")
        results["pool_error"] = str(e)

    try:
        # 2. Aggressive zombie cleanup
        stopped_zombies = run_async_in_sync(aggressive_zombie_cleanup())
        results["stopped_zombies"] = stopped_zombies
        logger.info(f"Emergency: Stopped {stopped_zombies} zombie tasks")

    except Exception as e:
        logger.error(f"Error in zombie cleanup: {e}")
        results["zombie_error"] = str(e)

    try:
        # 3. Redis sync
        sync_result = run_async_in_sync(enhanced_sync_pool_with_ecs())
        results["sync_result"] = sync_result
        logger.info(f"Emergency: Sync result: {sync_result}")

    except Exception as e:
        logger.error(f"Error in Redis sync: {e}")
        results["sync_error"] = str(e)

    results["status"] = "completed"
    logger.warning(f"Emergency cleanup completed: {results}")

    return results
