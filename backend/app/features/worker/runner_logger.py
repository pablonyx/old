"""
Comprehensive logging system for runner lifecycle events.
Extends BACKEND_RUNNER_LOGS to cover all aspects of runner management.
"""

import json
import time
import uuid
from enum import Enum
from typing import Any, Dict, Optional

from backend.app.core.category_logger import get_logger

logger = get_logger(__name__)


class RunnerEventType(str, Enum):
    """All runner lifecycle event types."""

    # Warm Pool Events
    POOL_PROVISION_START = "POOL_PROVISION_START"
    POOL_PROVISION_SUCCESS = "POOL_PROVISION_SUCCESS"
    POOL_PROVISION_FAILED = "POOL_PROVISION_FAILED"
    POOL_LEASE_ATTEMPT = "POOL_LEASE_ATTEMPT"
    POOL_LEASE_SUCCESS = "POOL_LEASE_SUCCESS"
    POOL_LEASE_FAILED = "POOL_LEASE_FAILED"
    POOL_RETURN_START = "POOL_RETURN_START"
    POOL_RETURN_SUCCESS = "POOL_RETURN_SUCCESS"
    POOL_RETURN_FAILED = "POOL_RETURN_FAILED"
    POOL_IDLE_ADD = "POOL_IDLE_ADD"
    POOL_IDLE_REMOVE = "POOL_IDLE_REMOVE"
    POOL_CLEANUP = "POOL_CLEANUP"
    POOL_HEALTH_CHECK = "POOL_HEALTH_CHECK"
    POOL_STATUS = "POOL_STATUS"
    POOL_RECONCILIATION_START = "POOL_RECONCILIATION_START"
    POOL_RECONCILIATION_END = "POOL_RECONCILIATION_END"
    POOL_RUNNER_LAUNCHED = "POOL_RUNNER_LAUNCHED"
    POOL_RUNNER_EXPIRED = "POOL_RUNNER_EXPIRED"

    # ECS Task Events
    ECS_TASK_START = "ECS_TASK_START"
    ECS_TASK_RUNNING = "ECS_TASK_RUNNING"
    ECS_TASK_STOPPED = "ECS_TASK_STOPPED"
    ECS_TASK_FAILED = "ECS_TASK_FAILED"
    ECS_TASK_HEALTH_CHECK = "ECS_TASK_HEALTH_CHECK"
    ECS_TASK_CLEANUP = "ECS_TASK_CLEANUP"
    ECS_VCPU_CHECK = "ECS_VCPU_CHECK"
    ECS_VCPU_LIMIT = "ECS_VCPU_LIMIT"

    # Docker Container Events
    DOCKER_START = "DOCKER_START"
    DOCKER_RUNNING = "DOCKER_RUNNING"
    DOCKER_STOPPED = "DOCKER_STOPPED"
    DOCKER_FAILED = "DOCKER_FAILED"

    # Runner Session Events
    SESSION_CREATE = "SESSION_CREATE"
    SESSION_REUSE = "SESSION_REUSE"
    SESSION_CONNECT = "SESSION_CONNECT"
    SESSION_DISCONNECT = "SESSION_DISCONNECT"
    SESSION_HEARTBEAT = "SESSION_HEARTBEAT"
    SESSION_EXPIRED = "SESSION_EXPIRED"

    # WebSocket Events
    WS_CONNECTED = "WS_CONNECTED"
    WS_DISCONNECTED = "WS_DISCONNECTED"
    CONNECTION_NOT_FOUND = "CONNECTION_NOT_FOUND"

    # Capacity & Scaling Events
    CAPACITY_CHECK = "CAPACITY_CHECK"
    CAPACITY_SCALE_UP = "CAPACITY_SCALE_UP"
    CAPACITY_SCALE_DOWN = "CAPACITY_SCALE_DOWN"
    CAPACITY_THROTTLED = "CAPACITY_THROTTLED"
    CAPACITY_LIMIT_REACHED = "CAPACITY_LIMIT_REACHED"

    # Lifecycle Management Events
    LIFECYCLE_START = "LIFECYCLE_START"
    LIFECYCLE_REGISTER = "LIFECYCLE_REGISTER"
    LIFECYCLE_CLEANUP_SCHEDULED = "LIFECYCLE_CLEANUP_SCHEDULED"
    LIFECYCLE_CLEANUP_EXECUTED = "LIFECYCLE_CLEANUP_EXECUTED"
    LIFECYCLE_FORCE_STOP = "LIFECYCLE_FORCE_STOP"

    # Error Events
    ERROR_GENERIC = "ERROR"
    ERROR_TIMEOUT = "ERROR_TIMEOUT"
    ERROR_NETWORK = "ERROR_NETWORK"
    ERROR_RESOURCE = "ERROR_RESOURCE"


class RunnerLogger:
    """Centralized logger for all runner lifecycle events."""

    PREFIX = "[BACKEND_RUNNER_LOGS]"

    def __init__(self) -> None:
        self._correlation_store: Dict[str, str] = {}

    def _generate_correlation_id(self) -> str:
        """Generate a unique correlation ID."""
        return f"corr-{uuid.uuid4().hex[:12]}"

    def _get_correlation_id(self, session_id: str) -> str:
        """Get or create correlation ID for a session."""
        if session_id not in self._correlation_store:
            self._correlation_store[session_id] = self._generate_correlation_id()
        return self._correlation_store[session_id]

    def _log(
        self,
        event: RunnerEventType,
        session_id: Optional[str] = None,
        details: Optional[Dict[str, Any]] = None,
        level: str = "info",
        correlation_id: Optional[str] = None,
    ) -> None:
        """Log a runner event with structured format."""
        # Build log entry
        entry: Dict[str, Any] = {
            "timestamp": time.time(),
            "event": event.value,
            "session_id": session_id,
            "correlation_id": correlation_id
            or (self._get_correlation_id(session_id) if session_id else None),
        }

        # Add details if provided
        if details:
            entry["details"] = details

        # Format message
        message_parts = [self.PREFIX, event.value]

        if session_id:
            message_parts.append(f"session={session_id}")

        if correlation_id or session_id:
            corr_id = correlation_id or (
                self._get_correlation_id(session_id) if session_id else None
            )
            message_parts.append(f"corr={corr_id}")

        if details:
            # Format key details for readability
            detail_parts = []
            for k, v in details.items():
                if isinstance(v, (dict, list)):
                    detail_parts.append(f"{k}={json.dumps(v)}")
                else:
                    detail_parts.append(f"{k}={v}")
            message_parts.append(" | ".join(detail_parts))

        message = " | ".join(message_parts)

        # Also print for immediate visibility

        # Log with appropriate level
        if level == "debug":
            logger.debug(message, extra={"runner_event": entry})
        elif level == "info":
            logger.info(message, extra={"runner_event": entry})
        elif level == "warning":
            logger.warning(message, extra={"runner_event": entry})
        elif level == "error":
            logger.error(message, extra={"runner_event": entry})

    # Warm Pool Methods
    def pool_provision_start(
        self, session_id: str, pool_size: int, target_size: int
    ) -> None:
        """Log start of pool provisioning."""
        self._log(
            RunnerEventType.POOL_PROVISION_START,
            session_id,
            {"current_size": pool_size, "target_size": target_size},
        )

    def pool_provision_success(self, session_id: str, container_id: str) -> None:
        """Log successful pool provisioning."""
        self._log(
            RunnerEventType.POOL_PROVISION_SUCCESS,
            session_id,
            {"container_id": container_id[:12] if container_id else None},
        )

    def pool_provision_failed(self, session_id: str, error: str) -> None:
        """Log failed pool provisioning."""
        self._log(
            RunnerEventType.POOL_PROVISION_FAILED,
            session_id,
            {"error": str(error)},
            level="error",
        )

    def pool_lease_attempt(self, session_id: str, available_count: int) -> None:
        """Log attempt to lease from pool."""
        self._log(
            RunnerEventType.POOL_LEASE_ATTEMPT,
            session_id,
            {"available_idle": available_count},
        )

    def pool_lease_success(
        self, session_id: str, warm_id: str, reused_from: str
    ) -> None:
        """Log successful lease from pool."""
        self._log(
            RunnerEventType.POOL_LEASE_SUCCESS,
            session_id,
            {"warm_runner_id": warm_id, "reused_from_session": reused_from},
        )

    def pool_lease_failed(self, session_id: str, reason: str) -> None:
        """Log failed lease from pool."""
        self._log(
            RunnerEventType.POOL_LEASE_FAILED,
            session_id,
            {"reason": reason},
            level="warning",
        )

    def pool_return_start(self, session_id: str, warm_id: str) -> None:
        """Log start of returning runner to pool."""
        self._log(
            RunnerEventType.POOL_RETURN_START,
            session_id,
            {"warm_runner_id": warm_id},
        )

    def pool_return_success(self, session_id: str, warm_id: str) -> None:
        """Log successful return to pool."""
        self._log(
            RunnerEventType.POOL_RETURN_SUCCESS,
            session_id,
            {"warm_runner_id": warm_id},
        )

    def pool_return_failed(self, session_id: str, error: str) -> None:
        """Log failed return to pool."""
        self._log(
            RunnerEventType.POOL_RETURN_FAILED,
            session_id,
            {"error": str(error)},
            level="error",
        )

    def pool_status(
        self, idle: int, in_use: int, total: int, healthy: Optional[int] = None
    ) -> None:
        """Log pool status."""
        details = {"idle": idle, "in_use": in_use, "total": total}
        if healthy is not None:
            details["healthy"] = healthy
        self._log(RunnerEventType.POOL_STATUS, details=details)

    def pool_idle_add(self, session_id: str) -> None:
        """Log runner added to idle pool."""
        self._log(RunnerEventType.POOL_IDLE_ADD, session_id)

    def pool_idle_remove(self, session_id: str, reason: str) -> None:
        """Log runner removed from idle pool."""
        self._log(RunnerEventType.POOL_IDLE_REMOVE, session_id, {"reason": reason})

    def pool_health_check(self, session_id: str, details: Dict[str, Any]) -> None:
        """Log pool health check."""
        self._log(
            RunnerEventType.POOL_HEALTH_CHECK,
            session_id,
            details,
            level="debug" if details.get("status") == "healthy" else "warning",
        )

    def pool_reconciliation_start(self) -> None:
        """Log start of pool reconciliation."""
        self._log(RunnerEventType.POOL_RECONCILIATION_START, details={})

    def pool_reconciliation_end(
        self,
        duration_seconds: float,
        expired_count: int,
        drained_count: int,
        launched_count: int,
    ) -> None:
        """Log end of pool reconciliation."""
        self._log(
            RunnerEventType.POOL_RECONCILIATION_END,
            details={
                "duration_seconds": duration_seconds,
                "expired_count": expired_count,
                "drained_count": drained_count,
                "launched_count": launched_count,
            },
        )

    def pool_runner_launched(
        self, session_id: str, task_arn: str, task_id: str
    ) -> None:
        """Log when a pool runner is launched."""
        self._log(
            RunnerEventType.POOL_RUNNER_LAUNCHED,
            session_id,
            {"task_arn": task_arn, "task_id": task_id},
        )

    def pool_runner_expired(
        self, session_id: str, reason: str, task_arn: Optional[str] = None
    ) -> None:
        """Log when a pool runner is expired."""
        details = {"reason": reason}
        if task_arn:
            details["task_arn"] = task_arn
        self._log(
            RunnerEventType.POOL_RUNNER_EXPIRED,
            session_id,
            details,
        )

    # ECS Task Methods
    def ecs_task_start(
        self,
        session_id: str,
        cluster: str,
        task_def: str,
        vcpu_used: float,
        vcpu_limit: float,
    ) -> None:
        """Log ECS task start."""
        self._log(
            RunnerEventType.ECS_TASK_START,
            session_id,
            {
                "cluster": cluster,
                "task_definition": task_def,
                "vcpu_used": vcpu_used,
                "vcpu_limit": vcpu_limit,
                "vcpu_available": vcpu_limit - vcpu_used,
            },
        )

    def ecs_task_running(self, session_id: str, task_arn: str, public_ip: str) -> None:
        """Log ECS task running."""
        self._log(
            RunnerEventType.ECS_TASK_RUNNING,
            session_id,
            {"task_arn": task_arn, "public_ip": public_ip},
        )

    def ecs_task_stopped(
        self, session_id: str, task_arn: str, reason: str, duration_seconds: float
    ) -> None:
        """Log ECS task stopped."""
        self._log(
            RunnerEventType.ECS_TASK_STOPPED,
            session_id,
            {
                "task_arn": task_arn,
                "reason": reason,
                "duration_seconds": round(duration_seconds, 2),
            },
        )

    def ecs_task_failed(
        self, session_id: str, error: str, task_arn: Optional[str] = None
    ) -> None:
        """Log ECS task failure."""
        details = {"error": str(error)}
        if task_arn:
            details["task_arn"] = task_arn
        self._log(RunnerEventType.ECS_TASK_FAILED, session_id, details, level="error")

    def ecs_vcpu_check(
        self, used: float, limit: float, available: float, tasks: int
    ) -> None:
        """Log vCPU check."""
        self._log(
            RunnerEventType.ECS_VCPU_CHECK,
            details={
                "vcpu_used": used,
                "vcpu_limit": limit,
                "vcpu_available": available,
                "running_tasks": tasks,
                "usage_percent": round((used / limit * 100), 1) if limit > 0 else 100,
            },
        )

    def ecs_vcpu_limit_reached(
        self, session_id: str, used: float, limit: float, attempted_cleanup: bool
    ) -> None:
        """Log vCPU limit reached."""
        self._log(
            RunnerEventType.ECS_VCPU_LIMIT,
            session_id,
            {
                "vcpu_used": used,
                "vcpu_limit": limit,
                "attempted_cleanup": attempted_cleanup,
            },
            level="warning",
        )

    def ecs_task_cleanup(self, session_id: str, details: Dict[str, Any]) -> None:
        """Log ECS task cleanup."""
        self._log(
            RunnerEventType.ECS_TASK_CLEANUP,
            session_id,
            details,
        )

    # Docker Container Methods
    def docker_start(self, session_id: str, image: str, environment_vars: int) -> None:
        """Log Docker container start."""
        self._log(
            RunnerEventType.DOCKER_START,
            session_id,
            {"image": image, "env_var_count": environment_vars},
        )

    def docker_running(self, session_id: str, container_id: str, port: str) -> None:
        """Log Docker container running."""
        self._log(
            RunnerEventType.DOCKER_RUNNING,
            session_id,
            {"container_id": container_id[:12], "port": port},
        )

    def docker_stopped(self, session_id: str, container_id: str) -> None:
        """Log Docker container stopped."""
        self._log(
            RunnerEventType.DOCKER_STOPPED,
            session_id,
            {"container_id": container_id[:12]},
        )

    def docker_failed(self, session_id: str, error: str) -> None:
        """Log Docker container failure."""
        self._log(
            RunnerEventType.DOCKER_FAILED,
            session_id,
            {"error": str(error)},
            level="error",
        )

    # Session Methods
    def session_create(self, session_id: str, mode: str, reused: bool = False) -> None:
        """Log session creation."""
        self._log(
            RunnerEventType.SESSION_CREATE,
            session_id,
            {"mode": mode, "reused": reused},
        )

    def session_connect(self, session_id: str, connection_type: str) -> None:
        """Log session connection."""
        self._log(
            RunnerEventType.SESSION_CONNECT,
            session_id,
            {"connection_type": connection_type},
        )

    def session_heartbeat(self, session_id: str, last_heartbeat_age: float) -> None:
        """Log session heartbeat."""
        self._log(
            RunnerEventType.SESSION_HEARTBEAT,
            session_id,
            {"heartbeat_age_seconds": round(last_heartbeat_age, 1)},
            level="debug",
        )

    # WebSocket Methods
    def ws_connected(
        self, session_id: str, connection_type: str, process_info: str
    ) -> None:
        """Log WebSocket connection."""
        self._log(
            RunnerEventType.WS_CONNECTED,
            session_id,
            {
                "connection_type": connection_type,
                "process_info": process_info,
            },
        )

    def ws_disconnected(
        self, session_id: str, connection_type: str, reason: str
    ) -> None:
        """Log WebSocket disconnection."""
        self._log(
            RunnerEventType.WS_DISCONNECTED,
            session_id,
            {
                "connection_type": connection_type,
                "reason": reason,
            },
        )

    def connection_not_found(self, session_id: str, connection_type: str) -> None:
        """Log when connection is not found."""
        self._log(
            RunnerEventType.CONNECTION_NOT_FOUND,
            session_id,
            {"connection_type": connection_type},
            level="warning",
        )

    # Capacity Methods
    def capacity_check(
        self,
        current_capacity: int,
        max_capacity: int,
        pending_requests: int,
        decision: str,
    ) -> None:
        """Log capacity check."""
        self._log(
            RunnerEventType.CAPACITY_CHECK,
            details={
                "current": current_capacity,
                "max": max_capacity,
                "pending": pending_requests,
                "decision": decision,
            },
        )

    def capacity_scale_up(self, current: int, target: int, reason: str) -> None:
        """Log capacity scale up."""
        self._log(
            RunnerEventType.CAPACITY_SCALE_UP,
            details={"current": current, "target": target, "reason": reason},
        )

    def capacity_scale_down(self, current: int, target: int, reason: str) -> None:
        """Log capacity scale down."""
        self._log(
            RunnerEventType.CAPACITY_SCALE_DOWN,
            details={"current": current, "target": target, "reason": reason},
        )

    def capacity_throttled(self, current: int, target: int, reason: str) -> None:
        """Log capacity throttling."""
        self._log(
            RunnerEventType.CAPACITY_THROTTLED,
            details={"current": current, "target": target, "reason": reason},
            level="warning",
        )

    # Lifecycle Methods
    def lifecycle_start(
        self, session_id: str, max_lifetime: int, scheduled_cleanup: bool
    ) -> None:
        """Log lifecycle management start."""
        self._log(
            RunnerEventType.LIFECYCLE_START,
            session_id,
            {
                "max_lifetime_seconds": max_lifetime,
                "scheduled_cleanup": scheduled_cleanup,
            },
        )

    def lifecycle_cleanup_scheduled(
        self, session_id: str, cleanup_time_seconds: int
    ) -> None:
        """Log scheduled cleanup."""
        self._log(
            RunnerEventType.LIFECYCLE_CLEANUP_SCHEDULED,
            session_id,
            {"cleanup_in_seconds": cleanup_time_seconds},
        )

    def lifecycle_cleanup_executed(
        self, session_id: str, forced: bool, runtime_seconds: float
    ) -> None:
        """Log cleanup execution."""
        self._log(
            RunnerEventType.LIFECYCLE_CLEANUP_EXECUTED,
            session_id,
            {
                "forced": forced,
                "runtime_seconds": round(runtime_seconds, 2),
            },
        )

    # Error Methods
    def error(
        self,
        operation: str,
        error: str,
        session_id: Optional[str] = None,
        details: Optional[Dict[str, Any]] = None,
    ) -> None:
        """Log generic error."""
        error_details = {"operation": operation, "error": str(error)}
        if details:
            error_details.update(details)
        self._log(
            RunnerEventType.ERROR_GENERIC, session_id, error_details, level="error"
        )

    # Generic logging methods for flexibility
    def info(
        self,
        message: str,
        session_id: Optional[str] = None,
        details: Optional[Dict[str, Any]] = None,
    ) -> None:
        """Log info-level message."""
        msg_details = {"message": message}
        if details:
            msg_details.update(details)
        self._log(
            RunnerEventType.ERROR_GENERIC,  # Using generic event type
            session_id,
            msg_details,
            level="info",
        )

    def debug(
        self,
        message: str,
        session_id: Optional[str] = None,
        details: Optional[Dict[str, Any]] = None,
    ) -> None:
        """Log debug-level message."""
        msg_details = {"message": message}
        if details:
            msg_details.update(details)
        self._log(
            RunnerEventType.ERROR_GENERIC,  # Using generic event type
            session_id,
            msg_details,
            level="debug",
        )

    def warning(
        self,
        message: str,
        session_id: Optional[str] = None,
        details: Optional[Dict[str, Any]] = None,
    ) -> None:
        """Log warning-level message."""
        msg_details = {"message": message}
        if details:
            msg_details.update(details)
        self._log(
            RunnerEventType.ERROR_GENERIC,  # Using generic event type
            session_id,
            msg_details,
            level="warning",
        )


# Global instance
runner_logger = RunnerLogger()
