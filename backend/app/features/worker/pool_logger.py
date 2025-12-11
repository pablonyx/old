"""
Centralized logging for warm pool events.
All warm pool related logs use the [WARM-POOL] prefix for easy filtering.
"""

from typing import Any, Optional

from backend.app.core.category_logger import get_logger

logger = get_logger(__name__)


class WarmPoolLogger:
    """Centralized logger for warm pool events."""

    PREFIX = "[WARM-POOL]"

    @classmethod
    def _log(
        cls, level: str, event: str, details: Optional[dict[str, Any]] = None
    ) -> None:
        """Log a warm pool event with consistent formatting."""
        message = f"{cls.PREFIX} {event}"
        if details:
            # Format details nicely
            detail_str = " | ".join(f"{k}={v}" for k, v in details.items())
            message = f"{message} | {detail_str}"

        # Also print for immediate visibility

        # Log to file/system logger
        if level == "info":
            logger.info(message)
        elif level == "warning":
            logger.warning(message)
        elif level == "error":
            logger.error(message)

    @classmethod
    def pool_status(cls, idle: int, in_use: int, total: int) -> None:
        """Log current pool status."""
        cls._log(
            "info", "POOL_STATUS", {"idle": idle, "in_use": in_use, "total": total}
        )

    @classmethod
    def lease_attempt(cls, available: int) -> None:
        """Log lease attempt."""
        cls._log("info", "LEASE_ATTEMPT", {"available_idle": available})

    @classmethod
    def lease_success(
        cls, session_id: str, was_warm_id: str, container_id: str
    ) -> None:
        """Log successful lease."""
        cls._log(
            "info",
            "LEASE_SUCCESS",
            {
                "session_id": session_id,
                "warm_runner_id": was_warm_id,
                "container": container_id[:12],
            },
        )

    @classmethod
    def lease_failed(cls, reason: str) -> None:
        """Log failed lease."""
        cls._log("warning", "LEASE_FAILED", {"reason": reason})

    @classmethod
    def runner_created(
        cls, session_id: str, container_id: Optional[str] = None
    ) -> None:
        """Log new runner creation."""
        details = {"session_id": session_id}
        if container_id:
            details["container"] = container_id[:12]
        cls._log("info", "RUNNER_CREATED", details)

    @classmethod
    def runner_added_to_pool(cls, session_id: str) -> None:
        """Log runner added to idle pool."""
        cls._log("info", "ADDED_TO_POOL", {"session_id": session_id})

    @classmethod
    def runner_returned(cls, session_id: str, warm_id: str) -> None:
        """Log runner returned to pool."""
        cls._log(
            "info", "RUNNER_RETURNED", {"session_id": session_id, "warm_id": warm_id}
        )

    @classmethod
    def runner_removed(cls, session_id: str, reason: str) -> None:
        """Log runner removal from pool."""
        cls._log("info", "RUNNER_REMOVED", {"session_id": session_id, "reason": reason})

    @classmethod
    def ensure_idle_triggered(cls, current: int, target: int, needed: int) -> None:
        """Log ensure idle operation."""
        cls._log(
            "info",
            "ENSURE_IDLE",
            {"current_idle": current, "target": target, "creating": needed},
        )

    @classmethod
    def ensure_idle_throttled(cls, elapsed: float, min_interval: int) -> None:
        """Log ensure idle throttling."""
        cls._log(
            "info",
            "ENSURE_IDLE_THROTTLED",
            {"elapsed_seconds": round(elapsed, 1), "min_interval": min_interval},
        )

    @classmethod
    def cleanup_stale(cls, removed_idle: int, removed_in_use: int) -> None:
        """Log stale runner cleanup."""
        if removed_idle > 0 or removed_in_use > 0:
            cls._log(
                "info",
                "CLEANUP_STALE",
                {"removed_idle": removed_idle, "removed_in_use": removed_in_use},
            )

    @classmethod
    def cleanup_excess(cls, count: int) -> None:
        """Log excess runner cleanup."""
        if count > 0:
            cls._log("info", "CLEANUP_EXCESS", {"removed": count})

    @classmethod
    def sync_performed(cls, stats: dict[str, int]) -> None:
        """Log pool synchronization results."""
        if any(stats.values()):
            cls._log("info", "SYNC_PERFORMED", stats)

    @classmethod
    def health_check(
        cls, idle: int, in_use: int, healthy: Optional[int] = None
    ) -> None:
        """Log health check results."""
        details = {"idle": idle, "in_use": in_use}
        if healthy is not None:
            details["healthy_idle"] = healthy
        cls._log("info", "HEALTH_CHECK", details)

    @classmethod
    def session_started(
        cls, session_id: str, reused: bool, warm_runner_id: Optional[str] = None
    ) -> None:
        """Log session start."""
        details = {"session_id": session_id, "reused": reused}
        if warm_runner_id:
            details["warm_runner_id"] = warm_runner_id
        cls._log("info", "SESSION_STARTED", details)

    @classmethod
    def session_stopped(cls, session_id: str, was_warm: bool) -> None:
        """Log session stop."""
        cls._log(
            "info",
            "SESSION_STOPPED",
            {"session_id": session_id, "was_warm_runner": was_warm},
        )

    @classmethod
    def error(cls, operation: str, error: str) -> None:
        """Log error."""
        cls._log("error", f"ERROR_{operation.upper()}", {"error": str(error)})


# Convenience instance
pool_logger = WarmPoolLogger()
