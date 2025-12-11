"""Connection health monitoring with retry logic."""
import asyncio
import logging
from datetime import datetime
from typing import Any, Dict, Set

logger = logging.getLogger(__name__)


class ConnectionHealthMonitor:
    """Monitors WebSocket connections with grace periods and retry logic."""

    def __init__(self) -> None:
        # Track connection states with grace periods
        self._connection_states: Dict[str, Dict[str, Any]] = {}
        self._reconnect_attempts: Dict[str, int] = {}
        self._max_reconnect_attempts = 3
        self._grace_period_seconds = 15  # Allow temporary disconnects
        self._reconnect_interval = 2  # Seconds between retry attempts

    def mark_connected(self, session_id: str) -> None:
        """Mark a connection as healthy."""
        self._connection_states[session_id] = {
            "status": "connected",
            "last_seen": datetime.utcnow(),
            "disconnected_at": None,
        }
        self._reconnect_attempts.pop(session_id, None)
        logger.info(f"Connection marked healthy: {session_id}")

    def mark_disconnected(self, session_id: str) -> None:
        """Mark a connection as disconnected but don't immediately fail it."""
        state = self._connection_states.get(session_id, {})

        if state.get("status") == "connected":
            # First disconnect - start grace period
            self._connection_states[session_id] = {
                "status": "grace_period",
                "last_seen": state.get("last_seen", datetime.utcnow()),
                "disconnected_at": datetime.utcnow(),
            }
            logger.warning(
                f"Connection {session_id} disconnected, starting {self._grace_period_seconds}s grace period"
            )

    def should_retry(self, session_id: str) -> bool:
        """Check if we should retry connecting to this session."""
        attempts = self._reconnect_attempts.get(session_id, 0)
        return attempts < self._max_reconnect_attempts

    def increment_retry(self, session_id: str) -> int:
        """Increment retry count and return the new count."""
        self._reconnect_attempts[session_id] = (
            self._reconnect_attempts.get(session_id, 0) + 1
        )
        return self._reconnect_attempts[session_id]

    async def is_healthy(self, session_id: str) -> bool:
        """Check if a connection is healthy, accounting for grace periods."""
        state = self._connection_states.get(session_id)

        if not state:
            return False

        if state["status"] == "connected":
            return True

        if state["status"] == "grace_period":
            # Check if grace period has expired
            disconnected_at = state.get("disconnected_at")
            if disconnected_at:
                elapsed = (datetime.utcnow() - disconnected_at).total_seconds()
                if elapsed < self._grace_period_seconds:
                    # Still in grace period
                    return True
                else:
                    # Grace period expired
                    logger.warning(
                        f"Connection {session_id} grace period expired after {elapsed:.1f}s"
                    )
                    self._connection_states[session_id]["status"] = "failed"

        return False

    def get_unhealthy_sessions(self, session_ids: Set[str]) -> Set[str]:
        """Get sessions that are definitively unhealthy (past grace period)."""
        unhealthy = set()

        for session_id in session_ids:
            if not asyncio.run(self.is_healthy(session_id)):
                unhealthy.add(session_id)

        return unhealthy

    def cleanup_old_states(self, active_sessions: Set[str]) -> None:
        """Clean up states for sessions that no longer exist."""
        to_remove = []
        for session_id in self._connection_states:
            if session_id not in active_sessions:
                to_remove.append(session_id)

        for session_id in to_remove:
            self._connection_states.pop(session_id, None)
            self._reconnect_attempts.pop(session_id, None)


# Global instance
connection_health: ConnectionHealthMonitor = ConnectionHealthMonitor()
