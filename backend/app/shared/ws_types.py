"""Shared WebSocket type definitions for type safety across the platform.

This module defines all WebSocket message types using discriminated unions
as recommended in TYPING_GUIDELINES.md to replace Dict[str, Any] usage.
"""

from datetime import datetime
from typing import Any, Dict, Literal, Optional, Union

from typing_extensions import TypedDict

from backend.app.core.types import CommandResult, StepPayload
from backend.app.features.worker.types import ConnectionType


# Base message types
class BaseWebSocketMessage(TypedDict):
    """Base type for all WebSocket messages."""

    timestamp: datetime


# Run WebSocket Messages
class RunConnectedMessage(TypedDict):
    """Connection established message for run updates."""

    event: Literal["connected"]
    data: Dict[str, Any]  # Contains run_id, status, execution_mode


class RunErrorMessage(TypedDict):
    """Error message for run updates."""

    event: Literal["error"]
    data: Dict[str, str]  # Contains message


class RunEventMessage(TypedDict):
    """Generic run event message."""

    event: str
    data: Dict[str, Any]


# Discriminated union for run messages
RunWebSocketMessage = Union[RunConnectedMessage, RunErrorMessage, RunEventMessage]


# AI Test Generation Messages
class AITestGenConnectedMessage(TypedDict):
    """Connected message for AI test generation."""

    event: Literal["connected"]
    data: Dict[str, Any]  # job_id, status, goal, starting_url


class AITestGenCompletedMessage(TypedDict):
    """Test generation completed message."""

    event: Literal["generation_completed"]
    data: Dict[str, Any]  # steps, yaml, draft_test_id


class AITestGenFailedMessage(TypedDict):
    """Test generation failed message."""

    event: Literal["generation_failed"]
    data: Dict[str, str]  # error


class AITestGenProgressMessage(TypedDict):
    """Progress update during test generation."""

    event: Literal["progress"]
    data: Dict[str, Any]  # percentage, message


class AITestGenClarificationMessage(TypedDict):
    """Clarification request from AI."""

    event: Literal["clarification_needed"]
    data: Dict[str, Any]  # question, options


class AITestGenCancelledMessage(TypedDict):
    """Test generation cancelled message."""

    event: Literal["generation_cancelled"]
    data: Dict[str, str]  # message


# Client to server messages for AI test gen
class AIClarificationAnswerMessage(TypedDict):
    """User's answer to clarification request."""

    event: Literal["clarification_answer"]
    data: Dict[str, Any]  # answer


class AICancelRequestMessage(TypedDict):
    """Request to cancel test generation."""

    event: Literal["cancel"]


# Discriminated union for AI test gen messages
AITestGenServerMessage = Union[
    AITestGenConnectedMessage,
    AITestGenCompletedMessage,
    AITestGenFailedMessage,
    AITestGenProgressMessage,
    AITestGenClarificationMessage,
    AITestGenCancelledMessage,
    RunErrorMessage,  # Reuse error message type
]

AITestGenClientMessage = Union[AIClarificationAnswerMessage, AICancelRequestMessage]


# AI Chat Messages
class AIChatUserMessage(TypedDict):
    """User message in AI chat."""

    type: Literal["user_message"]
    text: str
    context: Optional[Dict[str, Any]]


class AIChatAgentMessage(TypedDict):
    """Agent message in AI chat."""

    event: str  # Various agent events
    data: Optional[Dict[str, Any]]
    origin: str  # "agent" or "ui"
    job_id: str
    ts: str


class AIChatCompleteMessage(TypedDict):
    """Chat session complete message."""

    event: Literal["chat_complete"]


# Discriminated union for AI chat messages
AIChatClientMessage = AIChatUserMessage
AIChatServerMessage = Union[AIChatAgentMessage, AIChatCompleteMessage]


# Browser Initialization Messages
class BrowserNavigationCompleteMessage(TypedDict):
    """Navigation completed message."""

    type: Literal["navigation_complete"]
    data: Dict[str, Any]  # url
    timestamp: str


class BrowserNavigationFailedMessage(TypedDict):
    """Navigation failed message."""

    type: Literal["navigation_failed"]
    data: Dict[str, Any]  # url, reason
    timestamp: str


class BrowserAuthValidatedMessage(TypedDict):
    """Auth validation result message."""

    type: Literal["auth_validated"]
    data: Dict[str, Any]  # status, method
    timestamp: str


class BrowserAuthStartedMessage(TypedDict):
    """Auth module execution started."""

    type: Literal["auth_started"]
    data: Dict[str, Any]  # total_steps
    timestamp: str


class BrowserAuthProgressMessage(TypedDict):
    """Auth module execution progress."""

    type: Literal["auth_progress"]
    data: Dict[str, Any]  # current, total
    timestamp: str


class BrowserAuthCompletedMessage(TypedDict):
    """Auth module execution completed."""

    type: Literal["auth_completed"]
    data: Dict[str, Any]  # status
    timestamp: str


class BrowserAuthFailedMessage(TypedDict):
    """Auth module execution failed."""

    type: Literal["auth_failed"]
    data: Dict[str, Any]  # step, reason
    timestamp: str


class BrowserReadyMessage(TypedDict):
    """Browser fully initialized and ready."""

    type: Literal["browser_ready"]
    data: Dict[str, Any]  # url, initialized
    timestamp: str


class BrowserInitializationErrorMessage(TypedDict):
    """Browser initialization error."""

    type: Literal["initialization_error"]
    data: Dict[str, Any]  # error
    timestamp: str


# Discriminated union for browser initialization messages
BrowserInitMessage = Union[
    BrowserNavigationCompleteMessage,
    BrowserNavigationFailedMessage,
    BrowserAuthValidatedMessage,
    BrowserAuthStartedMessage,
    BrowserAuthProgressMessage,
    BrowserAuthCompletedMessage,
    BrowserAuthFailedMessage,
    BrowserReadyMessage,
    BrowserInitializationErrorMessage,
]


# Worker WebSocket Messages
class WorkerExecuteMessage(TypedDict):
    """Execute command message."""

    type: Literal["execute"]
    payload: StepPayload
    id: str


class WorkerStatusMessage(TypedDict):
    """Worker status update."""

    type: Literal["status"]
    status: str
    id: str


class WorkerResultMessage(TypedDict):
    """Command execution result."""

    type: Literal["result"]
    result: CommandResult
    id: str


class WorkerRecordingEventMessage(TypedDict):
    """Recording event from browser."""

    event: Literal["recording_event"]
    data: Dict[str, Any]  # type, target, data


class WorkerRecordingStatusMessage(TypedDict):
    """Recording status update."""

    event: Literal["recording_status"]
    type: Literal["recording_started", "recording_stopped"]
    data: Optional[Dict[str, Any]]  # events array when stopped


# Discriminated union for worker messages
WorkerWebSocketMessage = Union[
    WorkerExecuteMessage,
    WorkerStatusMessage,
    WorkerResultMessage,
    WorkerRecordingEventMessage,
    WorkerRecordingStatusMessage,
]


# WebSocket Manager Message Types
class WSManagerEventMessage(TypedDict):
    """Event message published to Redis channels."""

    event: str
    data: Dict[str, Any]
    timestamp: Optional[datetime]


# Connection Status Types
class ConnectionStatusInfo(TypedDict):
    """Connection status information."""

    session_id: str
    connection_type: ConnectionType
    connected: bool
    last_heartbeat: Optional[datetime]
    process_id: Optional[str]


# Registry Message Types
class RegistryHeartbeatMessage(TypedDict):
    """Heartbeat message for connection health."""

    type: Literal["heartbeat"]
    session_id: str
    connection_type: ConnectionType
    timestamp: datetime


class RegistryConnectionMessage(TypedDict):
    """Connection state change message."""

    type: Literal["connection"]
    action: Literal["register", "unregister"]
    session_id: str
    connection_type: ConnectionType
    metadata: Optional[Dict[str, Any]]


# Router Message Types (for cross-process communication)
class RouterDirectMessage(TypedDict):
    """Direct message routed to specific process."""

    id: str
    session_id: str
    connection_type: str  # String because it's serialized
    payload: Dict[str, Any]
    priority: int  # MessagePriority.value
    created_at: str  # ISO format datetime
    retry_count: int
    metadata: Dict[str, Any]


class RouterBroadcastMessage(TypedDict):
    """Broadcast message to multiple connections."""

    type: Literal["broadcast"]
    payload: Dict[str, Any]
    filter: Optional[Dict[str, Any]]  # Filter criteria


# Session Mapping Types
class SessionMappingInfo(TypedDict):
    """Session mapping information for warm pool transitions."""

    old_session_id: str
    new_session_id: str
    mapped_at: datetime
    ttl: int


# Metrics Types
class WebSocketMetrics(TypedDict):
    """WebSocket system metrics."""

    total_connections: int
    connections_by_type: Dict[str, int]
    messages_sent: int
    messages_received: int
    errors: int
    latency_ms: float


# Helper functions for type narrowing
def is_run_connected_message(msg: RunWebSocketMessage) -> bool:
    """Type guard for run connected messages."""
    return msg.get("event") == "connected"


def is_ai_test_gen_completed(msg: AITestGenServerMessage) -> bool:
    """Type guard for AI test generation completed messages."""
    return msg.get("event") == "generation_completed"


def is_worker_execute_message(msg: WorkerWebSocketMessage) -> bool:
    """Type guard for worker execute messages."""
    return msg.get("type") == "execute"


# Message factory functions
def create_error_message(message: str) -> RunErrorMessage:
    """Create a standardized error message."""
    return RunErrorMessage(event="error", data={"message": message})


def create_run_connected_message(
    run_id: str, status: str, execution_mode: Optional[str] = None
) -> RunConnectedMessage:
    """Create a run connected message."""
    return RunConnectedMessage(
        event="connected",
        data={"run_id": run_id, "status": status, "execution_mode": execution_mode},
    )


def create_recording_event_message(
    event_type: str, target: Optional[Dict[str, Any]], data: Optional[Dict[str, Any]]
) -> WorkerRecordingEventMessage:
    """Create a recording event message."""
    return WorkerRecordingEventMessage(
        event="recording_event",
        data={"type": event_type, "target": target, "data": data},
    )
