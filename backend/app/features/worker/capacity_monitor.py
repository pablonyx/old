"""
Capacity monitoring and alerting for vCPU usage.
"""

import json
from datetime import datetime
from typing import Any, Dict, List

from backend.app.container_manager import check_vcpu_availability
from backend.app.core import settings
from backend.app.core.category_logger import LogCategory, get_logger
from backend.app.features.worker.dynamic_pool import dynamic_pool_manager
from backend.app.features.worker.ecs_utils import aggressive_zombie_cleanup
from backend.app.features.worker.service import pool_status
from backend.app.redis_client import get_redis

# Initialize logger
logger = get_logger(__name__)


class CapacityMonitor:
    """Monitor vCPU usage and alert on thresholds."""

    def __init__(self) -> None:
        self.alert_threshold = 0.8  # 80% usage
        self.critical_threshold = 0.95  # 95% usage
        self.last_alert_time: Dict[
            str, float
        ] = {}  # Track when we last alerted for each level
        self.alert_cooldown = 300  # 5 minutes between same-level alerts

    async def monitor_and_alert(self) -> Dict[str, Any]:
        """Monitor vCPU usage and alert on thresholds."""
        try:
            # Get current vCPU usage
            vcpu_info = await check_vcpu_availability(settings.CLUSTER)
            usage_ratio = vcpu_info["usage_percent"] / 100

            logger.info(
                f"[CAPACITY MONITOR] vCPU usage: {vcpu_info['total_vcpus_used']:.1f}/{vcpu_info['vcpu_limit']} "
                f"({vcpu_info['usage_percent']:.1f}%)"
            )

            # Send metrics
            await self._send_metrics(vcpu_info)

            # Check thresholds and respond
            if usage_ratio >= self.critical_threshold:
                # Critical - emergency response
                await self._emergency_response(vcpu_info)
                return {
                    "status": "critical",
                    "usage_percent": vcpu_info["usage_percent"],
                    "action": "emergency_cleanup",
                }

            elif usage_ratio >= self.alert_threshold:
                # Warning - proactive cleanup
                await self._proactive_cleanup(vcpu_info)
                return {
                    "status": "warning",
                    "usage_percent": vcpu_info["usage_percent"],
                    "action": "proactive_cleanup",
                }

            else:
                # Normal - no action needed
                return {
                    "status": "normal",
                    "usage_percent": vcpu_info["usage_percent"],
                    "action": "none",
                }

        except Exception as e:
            logger.error(f"[CAPACITY MONITOR] Error monitoring capacity: {e}")
            return {"status": "error", "error": str(e)}

    async def _emergency_response(self, vcpu_info: Dict[str, Any]) -> None:
        """Emergency response for critical usage."""
        logger.critical(
            f"[CAPACITY MONITOR] CRITICAL vCPU usage: {vcpu_info['usage_percent']:.1f}%"
        )

        # Check alert cooldown
        import time

        current_time = time.time()
        last_critical = self.last_alert_time.get("critical", 0)

        if current_time - last_critical < self.alert_cooldown:
            logger.info(
                "[CAPACITY MONITOR] Skipping alert - cooldown active",
                category=LogCategory.WORKER,
            )
        else:
            # Send critical alert
            await self._send_alert(
                level="CRITICAL",
                message=f"vCPU usage critical: {vcpu_info['usage_percent']:.1f}%",
                details=vcpu_info,
            )
            self.last_alert_time["critical"] = current_time

        # Always perform emergency actions
        try:
            # 1. Stop all warm pool tasks immediately
            stopped_pool = await self._stop_all_warm_pool_tasks()
            logger.info(f"[CAPACITY MONITOR] Stopped {stopped_pool} warm pool tasks")

            # 2. Aggressive zombie cleanup
            stopped_zombies = await aggressive_zombie_cleanup()
            logger.info(f"[CAPACITY MONITOR] Cleaned up {stopped_zombies} zombie tasks")

            # 3. Record action in Redis for monitoring
            redis = await get_redis()
            action_data = {
                "timestamp": datetime.utcnow().isoformat(),
                "vcpu_usage": vcpu_info["usage_percent"],
                "stopped_pool": stopped_pool,
                "stopped_zombies": stopped_zombies,
            }
            await redis.setex(
                "capacity:last_emergency_action",
                3600,  # Keep for 1 hour
                json.dumps(action_data),
            )

        except Exception as e:
            logger.error(f"[CAPACITY MONITOR] Error in emergency response: {e}")

    async def _proactive_cleanup(self, vcpu_info: Dict[str, Any]) -> None:
        """Proactive cleanup for high usage."""
        logger.warning(
            f"[CAPACITY MONITOR] High vCPU usage: {vcpu_info['usage_percent']:.1f}%"
        )

        # Check alert cooldown
        import time

        current_time = time.time()
        last_warning = self.last_alert_time.get("warning", 0)

        if current_time - last_warning < self.alert_cooldown:
            logger.info(
                "[CAPACITY MONITOR] Skipping alert - cooldown active",
                category=LogCategory.WORKER,
            )
        else:
            # Send warning alert
            await self._send_alert(
                level="WARNING",
                message=f"vCPU usage high: {vcpu_info['usage_percent']:.1f}%",
                details=vcpu_info,
            )
            self.last_alert_time["warning"] = current_time

        # Perform proactive actions
        try:
            # 1. Reduce warm pool to minimum
            pool_adjustment = await dynamic_pool_manager.adjust_pool_size()
            logger.info(f"[CAPACITY MONITOR] Pool adjustment: {pool_adjustment}")

            # 2. Run zombie cleanup
            stopped_zombies = await aggressive_zombie_cleanup()
            if stopped_zombies > 0:
                logger.info(
                    f"[CAPACITY MONITOR] Cleaned up {stopped_zombies} zombie tasks"
                )

        except Exception as e:
            logger.error(f"[CAPACITY MONITOR] Error in proactive cleanup: {e}")

    async def _stop_all_warm_pool_tasks(self) -> int:
        """Stop all warm pool tasks to free resources."""
        await get_redis()
        stopped = 0

        try:
            # Get all idle tasks via pool_service
            from backend.app.features.worker import pool_service

            idle_tasks = await pool_service.list_idle_meta()

            for task in idle_tasks:
                try:
                    session_id = task.get("sessionId")

                    logger.info(f"[CAPACITY MONITOR] Stopping idle task {session_id}")

                    # Import stop_runner here to avoid circular import
                    from backend.app.container_manager import stop_runner

                    await stop_runner(task)

                    # Retire from pool
                    if session_id:
                        await pool_service.retire(session_id)

                    stopped += 1

                except Exception as e:
                    logger.error(f"[CAPACITY MONITOR] Error stopping task: {e}")

            # Don't delete the entire pool! The stopped tasks were already removed individually
            if stopped > 0:
                logger.info(f"[CAPACITY MONITOR] Stopped {stopped} warm pool tasks")

        except Exception as e:
            logger.error(f"[CAPACITY MONITOR] Error stopping warm pool: {e}")

        return stopped

    async def _send_alert(
        self, level: str, message: str, details: Dict[str, Any]
    ) -> None:
        """Send alert to monitoring systems."""
        alert_data = {
            "level": level,
            "message": message,
            "details": details,
            "timestamp": datetime.utcnow().isoformat(),
            "cluster": settings.CLUSTER,
        }

        # Log the alert
        if level == "CRITICAL":
            logger.critical(f"[ALERT] {message}")
        else:
            logger.warning(f"[ALERT] {message}")

        # Store in Redis for dashboard/API access
        redis = await get_redis()
        await redis.rpush("capacity:alerts", json.dumps(alert_data))
        await redis.ltrim("capacity:alerts", -100, -1)  # Keep last 100 alerts

        # TODO: Integrate with external alerting systems
        # - Send to Slack webhook
        # - Send to PagerDuty
        # - Send to CloudWatch/DataDog

    async def _send_metrics(self, vcpu_info: Dict[str, Any]) -> None:
        """Send metrics to monitoring systems."""
        metrics = [
            {
                "name": "fargate.vcpu.usage",
                "value": vcpu_info["total_vcpus_used"],
                "tags": {"cluster": settings.CLUSTER},
                "timestamp": datetime.utcnow().isoformat(),
            },
            {
                "name": "fargate.vcpu.available",
                "value": vcpu_info["vcpus_available"],
                "tags": {"cluster": settings.CLUSTER},
                "timestamp": datetime.utcnow().isoformat(),
            },
            {
                "name": "fargate.vcpu.usage_percent",
                "value": vcpu_info["usage_percent"],
                "tags": {"cluster": settings.CLUSTER},
                "timestamp": datetime.utcnow().isoformat(),
            },
            {
                "name": "fargate.tasks.running",
                "value": vcpu_info["running_tasks"],
                "tags": {"cluster": settings.CLUSTER},
                "timestamp": datetime.utcnow().isoformat(),
            },
        ]

        # Get pool status
        try:
            pool = await pool_status()
            metrics.extend(
                [
                    {
                        "name": "warm_pool.idle",
                        "value": pool["idle"],
                        "tags": {"cluster": settings.CLUSTER},
                        "timestamp": datetime.utcnow().isoformat(),
                    },
                    {
                        "name": "warm_pool.in_use",
                        "value": pool["in_use"],
                        "tags": {"cluster": settings.CLUSTER},
                        "timestamp": datetime.utcnow().isoformat(),
                    },
                ]
            )
        except Exception:
            pass

        # Store metrics in Redis for time-series analysis
        redis = await get_redis()
        for metric in metrics:
            await redis.zadd(
                f"metrics:{metric['name']}",
                {json.dumps(metric): datetime.utcnow().timestamp()},
            )
            # Keep only last 24 hours of metrics
            await redis.zremrangebyscore(
                f"metrics:{metric['name']}", 0, datetime.utcnow().timestamp() - 86400
            )

        logger.debug(f"[CAPACITY MONITOR] Sent {len(metrics)} metrics")

    async def get_capacity_history(
        self, hours: int = 1
    ) -> Dict[str, List[Dict[str, Any]]]:
        """Get capacity metrics history."""
        redis = await get_redis()
        import time

        start_time = time.time() - (hours * 3600)
        history = {}

        metric_names = [
            "fargate.vcpu.usage",
            "fargate.vcpu.usage_percent",
            "fargate.tasks.running",
            "warm_pool.idle",
        ]

        for metric_name in metric_names:
            data = await redis.zrangebyscore(
                f"metrics:{metric_name}", start_time, "+inf", withscores=True
            )

            history[metric_name] = [
                {**json.loads(item[0]), "timestamp": item[1]} for item in data
            ]

        return history


# Global instance
capacity_monitor = CapacityMonitor()
