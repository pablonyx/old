"""Natural Language Test Execution Event Types.

This module defines the event types and schemas for real-time streaming
of natural language test execution events.
"""
from datetime import datetime
from enum import Enum
from typing import Any, Dict, Optional, Union

from pydantic import BaseModel, Field


class NLExecutionEventType(str, Enum):
    """Types of events emitted during NL test execution."""

    # Lifecycle events
    EXECUTION_STARTED = "nl_execution_started"
    EXECUTION_COMPLETED = "nl_execution_completed"

    # Agent reasoning events
    AGENT_THINKING = "nl_agent_thinking"
    AGENT_ITERATION_START = "nl_agent_iteration_start"

    # Tool events
    TOOL_CALL = "nl_tool_call"
    TOOL_RESULT = "nl_tool_result"

    # Step events
    STEP_CREATED = "nl_step_created"
    STEP_COMPLETED = "nl_step_completed"

    # Error events
    EXECUTION_ERROR = "nl_execution_error"


class NLExecutionBaseEvent(BaseModel):
    """Base model for all NL execution events."""

    event: NLExecutionEventType
    run_id: str
    timestamp: datetime = Field(default_factory=datetime.utcnow)


class NLExecutionStartedEvent(NLExecutionBaseEvent):
    """Event emitted when NL test execution starts."""

    event: NLExecutionEventType = NLExecutionEventType.EXECUTION_STARTED
    test_id: int
    test_description: str
    base_url: Optional[str] = None


class NLExecutionCompletedEvent(NLExecutionBaseEvent):
    """Event emitted when NL test execution completes."""

    event: NLExecutionEventType = NLExecutionEventType.EXECUTION_COMPLETED
    success: bool
    summary: str
    error: Optional[str] = None
    total_steps: int
    duration_ms: int


class NLAgentThinkingEvent(NLExecutionBaseEvent):
    """Event emitted when agent is reasoning/thinking."""

    event: NLExecutionEventType = NLExecutionEventType.AGENT_THINKING
    iteration: int
    reasoning_text: str
    is_planning: bool = False


class NLAgentIterationStartEvent(NLExecutionBaseEvent):
    """Event emitted when agent starts a new iteration."""

    event: NLExecutionEventType = NLExecutionEventType.AGENT_ITERATION_START
    iteration: int
    max_iterations: int


class NLToolCallEvent(NLExecutionBaseEvent):
    """Event emitted when agent calls a tool."""

    event: NLExecutionEventType = NLExecutionEventType.TOOL_CALL
    tool_name: str
    tool_category: str  # 'exploration' or 'test_step'
    tool_input: Dict[str, Any]
    description: str  # Human-readable description of what the tool is doing


class NLToolResultEvent(NLExecutionBaseEvent):
    """Event emitted when tool execution completes."""

    event: NLExecutionEventType = NLExecutionEventType.TOOL_RESULT
    tool_name: str
    success: bool
    result: Dict[str, Any]
    error: Optional[str] = None
    duration_ms: int


class NLStepCreatedEvent(NLExecutionBaseEvent):
    """Event emitted when a new test step is created."""

    event: NLExecutionEventType = NLExecutionEventType.STEP_CREATED
    step_id: str
    step_type: str
    step_data: Dict[str, Any]
    agent_reasoning: str
    iteration: int
    order: int  # Order in the test sequence


class NLStepCompletedEvent(NLExecutionBaseEvent):
    """Event emitted when a step execution completes."""

    event: NLExecutionEventType = NLExecutionEventType.STEP_COMPLETED
    step_id: str
    status: str  # 'passed', 'failed', 'skipped'
    error: Optional[str] = None
    duration_ms: int


class NLExecutionErrorEvent(NLExecutionBaseEvent):
    """Event emitted when an error occurs during execution."""

    event: NLExecutionEventType = NLExecutionEventType.EXECUTION_ERROR
    error_type: str
    error_message: str
    details: Optional[Dict[str, Any]] = None
    recoverable: bool = False


# Type alias for all event types
NLExecutionEvent = Union[
    NLExecutionStartedEvent,
    NLExecutionCompletedEvent,
    NLAgentThinkingEvent,
    NLAgentIterationStartEvent,
    NLToolCallEvent,
    NLToolResultEvent,
    NLStepCreatedEvent,
    NLStepCompletedEvent,
    NLExecutionErrorEvent,
]


def create_event(event_type: NLExecutionEventType, **kwargs: Any) -> NLExecutionEvent:
    """Factory function to create the appropriate event based on type."""
    event_map = {
        NLExecutionEventType.EXECUTION_STARTED: NLExecutionStartedEvent,
        NLExecutionEventType.EXECUTION_COMPLETED: NLExecutionCompletedEvent,
        NLExecutionEventType.AGENT_THINKING: NLAgentThinkingEvent,
        NLExecutionEventType.AGENT_ITERATION_START: NLAgentIterationStartEvent,
        NLExecutionEventType.TOOL_CALL: NLToolCallEvent,
        NLExecutionEventType.TOOL_RESULT: NLToolResultEvent,
        NLExecutionEventType.STEP_CREATED: NLStepCreatedEvent,
        NLExecutionEventType.STEP_COMPLETED: NLStepCompletedEvent,
        NLExecutionEventType.EXECUTION_ERROR: NLExecutionErrorEvent,
    }

    event_class = event_map.get(event_type)
    if not event_class:
        raise ValueError(f"Unknown event type: {event_type}")

    return event_class(**kwargs)  # type: ignore[no-any-return]
