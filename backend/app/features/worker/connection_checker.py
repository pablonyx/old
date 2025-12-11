"""
Unified connection checking system - single source of truth for runner connectivity.

This module provides a unified way to check if a runner is truly connected,
using WebSocket state as the definitive indicator rather than checking multiple
disconnected Redis keys.
"""
import time
from typing import Any, Dict, Optional, Tuple

from redis.asyncio import Redis

from backend.app.core.category_logger import get_logger

logger = get_logger(__name__)


class ConnectionChecker:
    """
    Unified connection checker that provides single source of truth for runner connectivity.

    Principle: WebSocket connection state is the ONLY authoritative source.
    Everything else (heartbeats, Redis keys) are secondary indicators.
    """

    def __init__(self, redis_client: Redis, registry=None):
        self.redis = redis_client
        self._registry = registry

    async def is_runner_connected(
        self,
        session_id: str,
        check_websocket: bool = True,
        check_heartbeat: bool = True,
        heartbeat_threshold: int = 60,
    ) -> Tuple[bool, str]:
        """
        Check if a runner is truly connected.

        Args:
            session_id: The runner session ID to check
            check_websocket: Whether to check WebSocket connections (primary)
            check_heartbeat: Whether to check heartbeat (secondary)
            heartbeat_threshold: Max age in seconds for heartbeat to be considered fresh

        Returns:
            Tuple of (is_connected, reason_string)
        """
        reasons = []
        has_connection = False  # Initialize for use in later checks

        # PRIMARY CHECK: WebSocket connection
        if check_websocket:
            # Check if connection exists in registry
            # Use the registry instance passed in, or check Redis directly for Celery tasks
            if self._registry:
                has_connection = await self._registry.has_connection(
                    session_id, "control"
                )
            else:
                # For Celery tasks, check Redis directly
                ws_key = f"ws:registry:{session_id}:control"
                has_connection = await self.redis.exists(ws_key)

            if has_connection:
                # Connection is registered - check if it's actually alive via Redis
                ws_key = f"ws:registry:{session_id}:control"
                if await self.redis.exists(ws_key):
                    # Connection exists and is registered
                    return (True, "WebSocket registered and active")
                else:
                    reasons.append("Connection in registry but no Redis key")
            else:
                reasons.append("No control WebSocket registered")

        # SECONDARY CHECK: Heartbeat (only if WebSocket check inconclusive)
        if check_heartbeat and not has_connection:
            heartbeat_key = f"runner:heartbeat:{session_id}"
            last_heartbeat = await self.redis.get(heartbeat_key)

            if last_heartbeat:
                try:
                    age = time.time() - float(last_heartbeat)
                    if age <= heartbeat_threshold:
                        # Fresh heartbeat but no WebSocket - concerning state
                        reasons.append(f"Heartbeat fresh ({age:.1f}s) but no WebSocket")
                        # Don't consider this "connected" - WebSocket is truth
                        return (False, "; ".join(reasons))
                    else:
                        reasons.append(f"Heartbeat stale ({age:.1f}s old)")
                except (ValueError, TypeError):
                    reasons.append("Invalid heartbeat value")
            else:
                reasons.append("No heartbeat")

        # If we get here, runner is not connected
        return (False, "; ".join(reasons) if reasons else "No connection indicators")

    async def is_studio_connected(self, session_id: str) -> Tuple[bool, str]:
        """
        Check if a Studio frontend is connected to a session.

        Args:
            session_id: The studio session ID to check

        Returns:
            Tuple of (is_connected, reason_string)
        """
        # Check if steps connection exists in registry
        if self._registry:
            has_connection = await self._registry.has_connection(session_id, "steps")
        else:
            # For Celery tasks, check Redis directly
            ws_key = f"ws:registry:{session_id}:steps"
            has_connection = await self.redis.exists(ws_key)

        if has_connection:
            # Check if actually registered in Redis
            ws_key = f"ws:registry:{session_id}:steps"
            if await self.redis.exists(ws_key):
                return (True, "Studio WebSocket registered and active")
            else:
                return (False, "Studio in registry but no Redis key")

        return (False, "No Studio WebSocket connection")

    async def check_warm_runner_health(
        self, warm_runner_id: str, consumer_session_id: Optional[str] = None
    ) -> Dict[str, Any]:
        """
        Comprehensive health check for a warm runner.

        Args:
            warm_runner_id: The warm runner's session ID
            consumer_session_id: Optional consumer session ID if runner is in use

        Returns:
            Dict with health status and details
        """
        result = {
            "healthy": False,
            "warm_runner_id": warm_runner_id,
            "consumer_session_id": consumer_session_id,
            "runner_connected": False,
            "studio_connected": False,
            "is_orphaned": False,
            "reason": "",
            "details": {},
        }

        # Check runner connection
        runner_connected, runner_reason = await self.is_runner_connected(warm_runner_id)
        result["runner_connected"] = runner_connected
        result["details"]["runner"] = runner_reason

        # If runner has a consumer, check if it's orphaned
        if consumer_session_id:
            studio_connected, studio_reason = await self.is_studio_connected(
                consumer_session_id
            )
            result["studio_connected"] = studio_connected
            result["details"]["studio"] = studio_reason

            # Runner is orphaned if it's alive but Studio disconnected
            if runner_connected and not studio_connected:
                result["is_orphaned"] = True
                result["reason"] = f"Orphaned: runner alive but {studio_reason}"
            elif not runner_connected:
                result["reason"] = f"Runner disconnected: {runner_reason}"
            else:
                result["healthy"] = True
                result["reason"] = "Both runner and studio connected"
        else:
            # Idle runner - only check runner connection
            if runner_connected:
                result["healthy"] = True
                result["reason"] = "Idle runner connected"
            else:
                result["reason"] = f"Idle runner disconnected: {runner_reason}"

        return result


# Global instance for easy access
_checker: Optional[ConnectionChecker] = None


async def get_connection_checker() -> ConnectionChecker:
    """Get or create the global connection checker instance."""
    global _checker
    if _checker is None:
        from backend.app.redis_client import get_redis

        redis_client = await get_redis()
        _checker = ConnectionChecker(redis_client)
    return _checker
