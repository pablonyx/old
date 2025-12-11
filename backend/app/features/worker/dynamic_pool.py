"""
Dynamic warm pool management based on vCPU usage and load.
"""

import asyncio
import uuid
from typing import Any, Dict

from backend.app.container_manager import (
    check_vcpu_availability,
    start_runner,
    stop_runner,
)
from backend.app.core import settings
from backend.app.core.category_logger import LogCategory, get_logger
from backend.app.features.worker import pool_service
from backend.app.features.worker.runner_logger import runner_logger
from backend.app.features.worker.service import (
    _get_redis_client,
    pool_status,
)
from backend.app.features.worker.types import ConnectionType
from backend.app.features.worker.ws_registry import registry

# Initialize logger
logger = get_logger(__name__)


class DynamicWarmPool:
    """Dynamically adjust warm pool size based on vCPU usage and load."""

    def __init__(self) -> None:
        self.min_size = 1  # Minimum idle runners
        self.max_size = 3  # Maximum idle runners (reduced from 5)
        self.target_idle_ratio = 0.2  # Target 20% of capacity as warm pool
        self.last_adjustment = 0.0
        self.adjustment_cooldown = 120  # Seconds between adjustments

    async def adjust_pool_size(self) -> Dict[str, Any]:
        """Dynamically adjust pool based on usage patterns."""
        import time

        # Check cooldown
        current_time = time.time()
        if current_time - self.last_adjustment < self.adjustment_cooldown:
            logger.debug(
                f"[DYNAMIC POOL] Skipping adjustment - cooldown active "
                f"({current_time - self.last_adjustment:.1f}s since last adjustment)"
            )
            return {"status": "cooldown", "message": "Adjustment cooldown active"}

        try:
            # Get current vCPU availability
            vcpu_info = await check_vcpu_availability(settings.CLUSTER)
            current_pool = await pool_status()

            logger.info(
                f"[DYNAMIC POOL] Current state - vCPUs: {vcpu_info['total_vcpus_used']:.1f}/{vcpu_info['vcpu_limit']}, "
                f"Pool: {current_pool['idle']} idle, {current_pool['in_use']} in use"
            )

            # Calculate optimal pool size based on available capacity
            total_task_capacity = int(
                vcpu_info["vcpu_limit"] / 0.5
            )  # Each task uses 0.5 vCPU
            target_idle = max(
                self.min_size,
                min(self.max_size, int(total_task_capacity * self.target_idle_ratio)),
            )

            # Consider current usage patterns
            usage_percent = vcpu_info["usage_percent"]
            if usage_percent > 80:
                # High usage - reduce pool to minimum
                target_idle = self.min_size
                logger.info(
                    f"[DYNAMIC POOL] High vCPU usage ({usage_percent:.1f}%) - targeting minimum pool"
                )
            elif usage_percent < 40:
                # Low usage - can afford larger pool
                target_idle = min(self.max_size, target_idle + 1)
                logger.info(
                    f"[DYNAMIC POOL] Low vCPU usage ({usage_percent:.1f}%) - allowing larger pool"
                )

            # Adjust pool
            current_idle = current_pool["idle"]

            if current_idle < target_idle:
                # Start more warm runners
                to_start = target_idle - current_idle
                logger.info(
                    f"[DYNAMIC POOL] Starting {to_start} warm runners (current: {current_idle}, target: {target_idle})"
                )

                started = 0
                for i in range(to_start):
                    # Check vCPU availability before each start
                    vcpu_check = await check_vcpu_availability(settings.CLUSTER)
                    if vcpu_check["vcpus_available"] < 0.5:
                        logger.warning(
                            f"[DYNAMIC POOL] Insufficient vCPUs to start runner {i+1}/{to_start} "
                            f"(available: {vcpu_check['vcpus_available']:.1f})"
                        )
                        break

                    try:
                        session_id = f"warm-{uuid.uuid4()}"
                        await self._start_warm_runner(session_id)
                        started += 1

                        # Brief pause between starts
                        if i < to_start - 1:
                            await asyncio.sleep(2)

                    except Exception as e:
                        logger.error(f"[DYNAMIC POOL] Failed to start warm runner: {e}")
                        break

                self.last_adjustment = current_time
                return {
                    "status": "scaled_up",
                    "started": started,
                    "current_idle": current_idle + started,
                    "target_idle": target_idle,
                }

            elif current_idle > target_idle + 1:  # Allow some hysteresis
                # Remove excess idle runners
                to_remove = current_idle - target_idle
                logger.info(
                    f"[DYNAMIC POOL] Removing {to_remove} excess runners (current: {current_idle}, target: {target_idle})"
                )

                removed = 0
                for _ in range(to_remove):
                    if await self._remove_oldest_idle_runner():
                        removed += 1
                    else:
                        break

                self.last_adjustment = current_time
                return {
                    "status": "scaled_down",
                    "removed": removed,
                    "current_idle": current_idle - removed,
                    "target_idle": target_idle,
                }

            else:
                logger.info(
                    f"[DYNAMIC POOL] Pool size optimal (current: {current_idle}, target: {target_idle})"
                )
                return {
                    "status": "optimal",
                    "current_idle": current_idle,
                    "target_idle": target_idle,
                    "usage_percent": usage_percent,
                }

        except Exception as e:
            logger.error(f"[DYNAMIC POOL] Error adjusting pool: {e}")
            return {"status": "error", "error": str(e)}

    async def _start_warm_runner(self, session_id: str) -> Dict[str, Any]:
        """Start a single warm runner."""

        redis_client = await _get_redis_client()

        logger.info(f"[DYNAMIC POOL] Starting warm runner {session_id}")

        try:
            # Start runner
            meta = await start_runner(session_id, headless_mode=True)

            # Record start time for auto-termination
            import time

            await redis_client.set(
                f"runner:start_time:{session_id}",
                str(time.time()),
                ex=settings.WARM_POOL_MAX_AGE + 300,  # Expire after max age + buffer
            )

            # Wait for health check
            healthy = await self._wait_for_runner_health(session_id)

            if not healthy:
                logger.warning(
                    f"[DYNAMIC POOL] Runner {session_id} failed health check, stopping"
                )
                await stop_runner(meta)
                await redis_client.delete(f"runner:start_time:{session_id}")
                raise Exception("Runner failed health check")

            # Add to idle pool using pool_service
            await pool_service.on_control_ws_connected(
                session_id,
                meta.get("taskArn", ""),
                meta.get("devToolsUrl", ""),
                digest=meta.get("digest", "unknown"),
            )

            logger.info(f"[DYNAMIC POOL] Warm runner {session_id} started successfully")
            return meta  # type: ignore[no-any-return]

        except Exception as e:
            runner_logger.pool_provision_failed(session_id, str(e))
            logger.error(
                f"[DYNAMIC POOL] Failed to start warm runner {session_id}: {e}"
            )
            raise

    async def _wait_for_runner_health(
        self, session_id: str, max_attempts: int = 10
    ) -> bool:
        """Wait for runner to be healthy."""

        for attempt in range(max_attempts):
            # Check WebSocket connection
            control_conn = await registry.get_connection_info(
                session_id, ConnectionType.CONTROL
            )

            if control_conn:
                runner_logger.pool_health_check(
                    session_id, {"status": "healthy", "attempt": attempt + 1}
                )
                return True

            # Wait before retry
            wait_time = min(2**attempt, 3)  # Max 3 seconds
            logger.debug(
                f"[DYNAMIC POOL] Runner {session_id} not ready, waiting {wait_time}s..."
            )
            await asyncio.sleep(wait_time)

        runner_logger.pool_health_check(
            session_id, {"status": "failed", "max_attempts": max_attempts}
        )
        return False

    async def _remove_oldest_idle_runner(self) -> bool:
        """Remove the oldest idle runner from the pool."""

        logger = get_logger(__name__)

        redis_client = await _get_redis_client()

        # Get and lease the oldest idle runner
        task = await pool_service.lease()
        if not task:
            logger.debug(
                "[DYNAMIC POOL] No idle runners to remove", category=LogCategory.WORKER
            )
            return False

        try:
            session_id = task.get("sessionId")

            runner_logger.pool_idle_remove(session_id, "excess_capacity")

            # Stop the runner
            await stop_runner(task)

            # Clean up Redis keys
            keys_to_delete = [
                f"session:{session_id}",
                f"runner:heartbeat:{session_id}",
                f"runner:start_time:{session_id}",
            ]
            await redis_client.delete(*keys_to_delete)

            logger.info(f"[DYNAMIC POOL] Successfully removed idle runner {session_id}")
            return True

        except Exception as e:
            logger.error(f"[DYNAMIC POOL] Error removing idle runner: {e}")
            # Put it back if we failed to stop it
            if session_id:
                await pool_service.release_by_warm_id(session_id)
            return False


# Global instance
dynamic_pool_manager = DynamicWarmPool()
