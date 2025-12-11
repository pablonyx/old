"""Event types for real-time test execution monitoring.

These events are published to Redis during test execution to provide
live updates to the UI for both regular and natural language tests.
"""
from datetime import datetime
from enum import Enum
from typing import Optional, Union

from pydantic import BaseModel


class ExecutionEventType(str, Enum):
    """Types of execution events."""

    EXECUTION_STARTED = "execution_started"
    STEP_STARTED = "step_started"
    STEP_COMMAND = "step_command"
    STEP_COMPLETED = "step_completed"
    EXECUTION_COMPLETED = "execution_completed"


class ExecutionStartedEvent(BaseModel):
    """Event published when test execution begins."""

    event: str = ExecutionEventType.EXECUTION_STARTED
    run_id: str
    total_steps: int
    test_name: str
    execution_mode: str  # "regular" or "natural_language"
    timestamp: datetime


class StepStartedEvent(BaseModel):
    """Event published when a step begins execution."""

    event: str = ExecutionEventType.STEP_STARTED
    run_id: str
    step_index: int
    step_id: str
    step_type: str
    description: str
    timestamp: datetime


class StepCommandEvent(BaseModel):
    """Event published for individual commands within a step."""

    event: str = ExecutionEventType.STEP_COMMAND
    run_id: str
    step_id: str
    command_id: str
    command_type: str  # "click", "type", "navigate", etc.
    target: Optional[str] = None
    value: Optional[str] = None
    status: str  # "sent", "executing", "completed", "failed"
    error: Optional[str] = None
    timestamp: datetime


class StepCompletedEvent(BaseModel):
    """Event published when a step completes."""

    event: str = ExecutionEventType.STEP_COMPLETED
    run_id: str
    step_index: int
    step_id: str
    status: str  # "passed" or "failed"
    duration_ms: int
    error: Optional[str] = None
    timestamp: datetime


class ExecutionCompletedEvent(BaseModel):
    """Event published when test execution completes."""

    event: str = ExecutionEventType.EXECUTION_COMPLETED
    run_id: str
    status: str  # "completed" or "failed"
    total_duration_ms: int
    passed_steps: int
    failed_steps: int
    timestamp: datetime


# Union type for all execution events
ExecutionEvent = Union[
    ExecutionStartedEvent,
    StepStartedEvent,
    StepCommandEvent,
    StepCompletedEvent,
    ExecutionCompletedEvent,
]
