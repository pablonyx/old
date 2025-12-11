"""Type definitions for the worker module.

This module contains TypedDict, type aliases, and other type definitions
used throughout the worker feature to replace loose Dict[str, Any] types.
"""

from enum import Enum
from typing import Any, Dict, List, Literal, Optional, Union

from typing_extensions import TypedDict

# Type aliases
SessionId = str
ContainerId = str
TaskArn = str
ProcessId = str


class ConnectionType(str, Enum):
    """Types of WebSocket connections."""

    CONTROL = "control"  # Runner agent connections
    STEPS = "steps"  # Studio frontend connections


class ConnectionStatus(str, Enum):
    """Connection status for runners."""

    CONNECTED = "connected"
    DISCONNECTED = "disconnected"
    UNKNOWN = "unknown"


class RunnerStatus(str, Enum):
    """Status of a runner in the pool."""

    IDLE = "idle"
    IN_USE = "in_use"
    STARTING = "starting"
    STOPPING = "stopping"
    UNHEALTHY = "unhealthy"


# TypedDict definitions for structured data
class RunnerMetadata(TypedDict):
    """Metadata for a runner instance."""

    sessionId: str
    devToolsUrl: str
    container_id: Optional[str]
    task_arn: Optional[str]
    created_at: Optional[str]
    warm_runner_id: Optional[str]
    auth_module_id: Optional[int]
    is_auth_module_run: Optional[bool]
    org_id: Optional[int]
    test_slug: Optional[str]


class FileMetadata(TypedDict):
    """Metadata for a test file."""

    id: str
    filename: str
    size: int
    content_type: str
    s3_key: str


class FileProvisionData(TypedDict):
    """Data for file provisioning."""

    files: List[FileMetadata]


class FileToSend(TypedDict):
    """File data prepared for sending to runner."""

    filename: str
    content: str  # base64 encoded
    size: int


class ProvisionCommand(TypedDict):
    """Command to provision files to a runner."""

    type: Literal["provision_files"]
    files: List[FileToSend]


class PoolStatus(TypedDict):
    """Status of the warm runner pool."""

    idle: int
    in_use: int
    total: int


class PoolScaleResult(TypedDict):
    """Result of scaling the warm pool."""

    before: PoolStatus
    after: PoolStatus


class ECSTaskCount(TypedDict):
    """ECS task count comparison."""

    ecs_tasks: int
    redis_total: int
    redis_idle: int
    redis_in_use: int
    mismatch: bool
    difference: int


class ECSTaskCountError(TypedDict):
    """Error response for ECS task count."""

    error: str


class PoolSyncResult(TypedDict):
    """Result of syncing pool with ECS."""

    removed_idle: int
    removed_in_use: int
    total_removed: int
    new_pool_status: PoolStatus
    running_ecs_sessions: int


class PoolSyncError(TypedDict):
    """Error response for pool sync."""

    error: str


class SessionMetadata(TypedDict, total=False):
    """Complete session metadata stored in Redis."""

    sessionId: str
    devToolsUrl: str
    container_id: Optional[str]
    task_arn: Optional[str]
    warm_runner_id: Optional[str]
    auth_module_id: Optional[int]
    is_auth_module_run: Optional[bool]
    org_id: Optional[int]
    test_slug: Optional[str]
    connectedAt: Optional[float]
    processId: Optional[str]
    connectionType: Optional[str]


class StopWorkerResult(TypedDict):
    """Result of stopping a worker session."""

    status: Literal["stopped", "returned_to_pool", "not_found"]


class HealthCheckResult(TypedDict):
    """Result of runner health check."""

    healthy: bool
    session_id: str
    attempts: int
    connection_type: Optional[str]


class CleanupResult(TypedDict):
    """Result of cleanup operations."""

    disconnected_cleaned: int
    orphaned_recycled: int
    over_provisioned_cleaned: Optional[int]
    total_cleaned: int
    total_recycled: int
    before: PoolStatus
    after: PoolStatus
    desired_idle: Optional[int]


class TaskDebugInfo(TypedDict, total=False):
    """Debug information for a task."""

    session_id: Optional[str]
    container_id: Optional[str]
    task_arn: Optional[str]
    devtools_url: Optional[str]
    is_connected: Optional[bool]
    created_at: Optional[str]
    error: Optional[str]
    raw: Optional[str]


class PoolDebugInfo(TypedDict):
    """Detailed debug information for the pool."""

    status: PoolStatus
    desired_idle: int
    idle_tasks: List[TaskDebugInfo]
    in_use_tasks: List[TaskDebugInfo]
    active_sessions: List[TaskDebugInfo]
    duplicate_containers: Dict[str, int]
    summary: Dict[str, int]


class ConnectionInfo(TypedDict):
    """Information about a WebSocket connection."""

    session_id: str
    has_agent: bool
    agent_process: Optional[str]
    is_local: bool
    has_heartbeat: bool
    session_exists: bool
    step_connections: int
    current_process: Dict[str, str]


class RecordingEvent(TypedDict):
    """Recording event from browser."""

    type: str
    target: Optional[Dict[str, Any]]
    data: Optional[Dict[str, Any]]
    timestamp: Optional[float]


class WebSocketMessage(TypedDict):
    """Generic WebSocket message."""

    type: str
    payload: Optional[Dict[str, Any]]
    id: Optional[str]
    event: Optional[str]
    data: Optional[Any]


class RunnerHeartbeat(TypedDict):
    """Runner heartbeat data."""

    session_id: str
    timestamp: float
    status: RunnerStatus


class AuthContext(TypedDict, total=False):
    """Authentication context for a test run."""

    expected_redirect_url: Optional[str]
    cookies: Optional[List[Dict[str, Any]]]
    local_storage: Optional[Dict[str, Any]]
    session_storage: Optional[Dict[str, Any]]


class StartWorkerParams(TypedDict, total=False):
    """Parameters for starting a worker session."""

    session_id: Optional[str]
    start_url: Optional[str]
    test_slug: Optional[str]
    org_id: Optional[int]
    auth_context: Optional[AuthContext]
    is_auth_module: bool
    headless_mode: bool
    force_new_context: bool


# Result types for service functions
StartWorkerResult = RunnerMetadata
RestartWorkerResult = RunnerMetadata
GetSessionMetadataResult = Optional[SessionMetadata]
LeaseIdleResult = Optional[RunnerMetadata]
CountECSTasksResult = Union[ECSTaskCount, ECSTaskCountError]
SyncPoolWithECSResult = Union[PoolSyncResult, PoolSyncError]
ProvisionFilesResult = bool


class LocalDevResponse(TypedDict):
    """Response for local dev mode operations."""

    message: str


class CapacityInfo(TypedDict):
    """vCPU capacity information."""

    used: int
    limit: int
    available: int
    usage_percentage: float


class CapacityAlert(TypedDict):
    """Capacity alert information."""

    level: Literal["warning", "critical"]
    message: str
    timestamp: str
    usage_percentage: float


class CapacityStatus(TypedDict):
    """Complete capacity status."""

    vcpu: CapacityInfo
    pool: PoolStatus
    recent_alerts: List[CapacityAlert]
    thresholds: Dict[str, int]
