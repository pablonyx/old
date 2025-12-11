"""
Task lifecycle manager with guaranteed cleanup.
"""

import asyncio
import json
import time
from typing import Any, Dict, Optional

from backend.app.container_manager import start_runner, stop_runner
from backend.app.core.category_logger import get_logger
from backend.app.features.worker import pool_service
from backend.app.redis_client import get_redis

logger = get_logger(__name__)


class TaskLifecycleManager:
    """Manage task lifecycle with guaranteed cleanup."""

    def __init__(self) -> None:
        self.task_registry: Dict[
            str, Dict[str, Any]
        ] = {}  # In-memory tracking as backup
        self.default_max_lifetime = 1200  # 20 minutes
        self._cleanup_tasks: Dict[str, asyncio.Task[Any]] = {}  # Track cleanup tasks

    async def start_task_with_lifecycle(
        self,
        session_id: str,
        env_vars: Optional[Dict[str, Any]] = None,
        headless_mode: bool = True,
        max_lifetime: Optional[int] = None,
    ) -> Dict[str, Any]:
        """Start task with guaranteed cleanup."""
        if max_lifetime is None:
            max_lifetime = self.default_max_lifetime

        logger.info(
            f"[LIFECYCLE] Starting task {session_id} with max lifetime {max_lifetime}s"
        )

        try:
            # Start the task
            meta = await start_runner(
                session_id, env_vars=env_vars, headless_mode=headless_mode
            )

            # Register in multiple places for redundancy
            await self._register_task(session_id, meta)

            # Schedule automatic cleanup
            cleanup_task = asyncio.create_task(
                self._auto_cleanup_task(session_id, max_lifetime)
            )
            self._cleanup_tasks[session_id] = cleanup_task

            logger.info(
                f"[LIFECYCLE] Task {session_id} started with lifecycle management"
            )
            return meta  # type: ignore[no-any-return]

        except Exception as e:
            logger.error(f"[LIFECYCLE] Failed to start task {session_id}: {e}")
            # Cleanup on failure
            await self._emergency_cleanup(session_id)
            raise

    async def _register_task(self, session_id: str, meta: Dict[str, Any]) -> None:
        """Multi-layer registration for redundancy."""
        current_time = time.time()
        redis = await get_redis()

        # 1. Redis with TTL (primary)
        lifecycle_data = {
            "meta": meta,
            "started": current_time,
            "last_seen": current_time,
            "session_id": session_id,
        }

        await redis.setex(
            f"task:lifecycle:{session_id}",
            1800,  # 30 min TTL
            json.dumps(lifecycle_data),
        )

        # 2. In-memory backup
        self.task_registry[session_id] = {
            "meta": meta,
            "started": current_time,
            "last_seen": current_time,
        }

        # 3. Set expiration on all related keys
        ttl = self.default_max_lifetime + 300  # Max lifetime + 5 min buffer
        keys_to_expire = [
            f"session:{session_id}",
            f"ecs:task:{session_id}",
            f"runner:heartbeat:{session_id}",
            f"runner:start_time:{session_id}",
        ]

        for key in keys_to_expire:
            if await redis.exists(key):
                await redis.expire(key, ttl)

        logger.debug(f"[LIFECYCLE] Registered task {session_id} in multiple layers")

    async def _auto_cleanup_task(self, session_id: str, max_lifetime: int) -> None:
        """Guaranteed cleanup after max_lifetime."""
        logger.info(
            f"[LIFECYCLE] Scheduled cleanup for {session_id} in {max_lifetime}s"
        )

        try:
            # Wait for max lifetime
            await asyncio.sleep(max_lifetime)

            # Check if still running
            if await self._is_task_active(session_id):
                logger.warning(
                    f"[LIFECYCLE] Force stopping task {session_id} after {max_lifetime}s"
                )
                await self._force_stop_task(session_id)
            else:
                logger.info(
                    f"[LIFECYCLE] Task {session_id} already stopped, cleaning up state"
                )
                await self._cleanup_task_state(session_id)

        except asyncio.CancelledError:
            logger.info(f"[LIFECYCLE] Cleanup cancelled for {session_id}")
            raise
        except Exception as e:
            logger.error(f"[LIFECYCLE] Error in auto cleanup for {session_id}: {e}")
            # Try emergency cleanup
            await self._emergency_cleanup(session_id)

    async def _is_task_active(self, session_id: str) -> bool:
        """Check if task is still active."""
        redis = await get_redis()

        # Check multiple indicators
        checks = [
            await redis.exists(f"session:{session_id}"),
            await redis.exists(f"runner:heartbeat:{session_id}"),
            session_id in self.task_registry,
        ]

        return any(checks)

    async def _get_task_metadata(self, session_id: str) -> Optional[Dict[str, Any]]:
        """Get task metadata from any available source."""
        redis = await get_redis()

        # Try Redis first
        lifecycle_data = await redis.get(f"task:lifecycle:{session_id}")
        if lifecycle_data:
            try:
                data = json.loads(lifecycle_data)
                return data.get("meta")  # type: ignore[no-any-return]
            except Exception:
                pass

        # Try session data
        session_data = await redis.get(f"session:{session_id}")
        if session_data:
            try:
                return json.loads(session_data)  # type: ignore[no-any-return]
            except Exception:
                pass

        # Try in-memory registry
        if session_id in self.task_registry:
            return self.task_registry[session_id].get("meta")

        return None

    async def _force_stop_task(self, session_id: str) -> None:
        """Force stop with comprehensive cleanup."""
        logger.info(f"[LIFECYCLE] Force stopping task {session_id}")

        # Get task metadata from any available source
        meta = await self._get_task_metadata(session_id)

        if meta:
            try:
                await stop_runner(meta)
                logger.info(f"[LIFECYCLE] Successfully stopped runner {session_id}")
            except Exception as e:
                logger.error(f"[LIFECYCLE] Error stopping runner {session_id}: {e}")
        else:
            logger.warning(
                f"[LIFECYCLE] No metadata found for {session_id}, skipping stop_runner"
            )

        # Clean up state regardless
        await self._cleanup_task_state(session_id)

    async def _cleanup_task_state(self, session_id: str) -> None:
        """Clean ALL Redis keys and internal state."""
        redis = await get_redis()

        # Comprehensive key cleanup
        keys_to_delete = [
            f"session:{session_id}",
            f"session:{session_id}:*",  # Any sub-keys
            f"ecs:task:{session_id}",
            f"runner:heartbeat:{session_id}",
            f"runner:start_time:{session_id}",
            f"task:lifecycle:{session_id}",
            f"runner:last_verified:{session_id}",
        ]

        # Find and delete all matching keys
        for pattern in keys_to_delete:
            if "*" in pattern:
                # Use SCAN for patterns
                cursor = 0
                while True:
                    cursor, keys = await redis.scan(cursor, match=pattern, count=100)
                    if keys:
                        await redis.delete(*keys)
                    if cursor == 0:
                        break
            else:
                # Direct delete
                await redis.delete(pattern)

        # Remove from warm pool if present
        await self._remove_from_pools(session_id)

        # Remove from in-memory registry
        self.task_registry.pop(session_id, None)

        # Cancel cleanup task if exists
        if session_id in self._cleanup_tasks:
            task = self._cleanup_tasks.pop(session_id)
            if not task.done():
                task.cancel()

        logger.info(f"[LIFECYCLE] Cleaned up all state for {session_id}")

    async def _remove_from_pools(self, session_id: str) -> None:
        """Remove task from warm pool lists."""
        # Use pool_service to remove from pools
        try:
            await pool_service.retire(session_id)
            logger.debug(f"[LIFECYCLE] Removed {session_id} from warm pools")
        except Exception:
            pass

    async def _emergency_cleanup(self, session_id: str) -> None:
        """Emergency cleanup when things go wrong."""
        logger.warning(f"[LIFECYCLE] Emergency cleanup for {session_id}")

        try:
            # Try to stop if possible
            meta = await self._get_task_metadata(session_id)
            if meta:
                try:
                    await stop_runner(meta)
                except Exception:
                    pass

            # Force cleanup state
            await self._cleanup_task_state(session_id)

        except Exception as e:
            logger.error(f"[LIFECYCLE] Emergency cleanup failed for {session_id}: {e}")

    async def stop_task(self, session_id: str) -> bool:
        """Manually stop a task with lifecycle management."""
        logger.info(f"[LIFECYCLE] Manual stop requested for {session_id}")

        if await self._is_task_active(session_id):
            await self._force_stop_task(session_id)
            return True
        else:
            logger.info(f"[LIFECYCLE] Task {session_id} not active")
            # Clean up any remaining state
            await self._cleanup_task_state(session_id)
            return False

    async def extend_task_lifetime(
        self, session_id: str, additional_seconds: int
    ) -> bool:
        """Extend the lifetime of a task."""
        if session_id not in self._cleanup_tasks:
            logger.warning(f"[LIFECYCLE] No cleanup task found for {session_id}")
            return False

        # Cancel existing cleanup
        task = self._cleanup_tasks[session_id]
        if not task.done():
            task.cancel()

        # Schedule new cleanup
        new_cleanup = asyncio.create_task(
            self._auto_cleanup_task(session_id, additional_seconds)
        )
        self._cleanup_tasks[session_id] = new_cleanup

        # Update last_seen
        if session_id in self.task_registry:
            self.task_registry[session_id]["last_seen"] = time.time()

        logger.info(
            f"[LIFECYCLE] Extended lifetime for {session_id} by {additional_seconds}s"
        )
        return True

    def get_managed_tasks(self) -> Dict[str, Dict[str, Any]]:
        """Get information about all managed tasks."""
        current_time = time.time()
        result = {}

        for session_id, info in self.task_registry.items():
            result[session_id] = {
                "started": info["started"],
                "last_seen": info["last_seen"],
                "age_seconds": current_time - info["started"],
                "has_cleanup_task": session_id in self._cleanup_tasks,
            }

        return result


# Global instance
lifecycle_manager = TaskLifecycleManager()
