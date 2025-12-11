"""Pydantic schemas for recording feature."""

from datetime import datetime
from enum import Enum
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, Field


class RecordingEventType(str, Enum):
    """Types of browser recording events."""

    CLICK = "click"
    TYPE = "type"
    SELECT = "select"
    NAVIGATION = "navigation"
    SUBMIT = "submit"
    FOCUS = "focus"
    BLUR = "blur"
    SCROLL = "scroll"
    HOVER = "hover"


class RecordingStepStatus(str, Enum):
    """Status of a recording step."""

    PENDING = "pending"
    STREAMING = "streaming"
    CONFIRMING = "confirming"
    CONFIRMED = "confirmed"
    MERGED = "merged"


class RecordingStepType(str, Enum):
    """Types of steps that can be created from recordings."""

    CLICK = "CLICK"
    TYPE = "TYPE"
    SELECT = "SELECT"
    NAVIGATE = "NAVIGATE"
    WAIT_FOR_URL = "WAIT_FOR_URL"
    SCROLL = "SCROLL"
    HOVER = "HOVER"


class ElementTarget(BaseModel):
    """Target element information."""

    selector: Optional[str] = None
    tagName: str
    text: Optional[str] = ""
    attributes: Dict[str, str] = Field(default_factory=dict)
    description: Optional[str] = None


class RecordingEvent(BaseModel):
    """A single recording event from the browser."""

    type: RecordingEventType
    timestamp: float
    target: ElementTarget
    data: Optional[Dict[str, Any]] = None
    event_id: Optional[str] = None

    class Config:
        use_enum_values = True


class RecordingStep(BaseModel):
    """A test step created from recording events."""

    id: str
    type: RecordingStepType
    status: RecordingStepStatus
    payload: Dict[str, Any]
    source_events: List[str] = Field(default_factory=list)
    created_at: datetime = Field(default_factory=datetime.utcnow)
    confirmed_at: Optional[datetime] = None

    class Config:
        use_enum_values = True


class RecordingStepEvent(BaseModel):
    """WebSocket event for recording step updates."""

    type: str  # recording.step.create, recording.step.update, etc.
    data: Dict[str, Any]


class RecordingSession(BaseModel):
    """Recording session metadata."""

    session_id: str
    studio_session_id: str
    started_at: datetime = Field(default_factory=datetime.utcnow)
    ended_at: Optional[datetime] = None
    event_count: int = 0
    step_count: int = 0


# WebSocket message schemas
class StartRecordingMessage(BaseModel):
    """Message to start recording."""

    type: str = Field(default="start_recording")
    session_id: str


class StopRecordingMessage(BaseModel):
    """Message to stop recording."""

    type: str = Field(default="stop_recording")
    session_id: str


class ProcessRecordingEventMessage(BaseModel):
    """Message to process a recording event."""

    type: str = Field(default="process_recording_event")
    event: Dict[str, Any]  # Will be validated as RecordingEvent


# Response models for endpoints that were returning Dict[str, Any]


class RecordingSessionInfo(BaseModel):
    """Response for getting recording session information."""

    error: Optional[str] = None
    session_id: Optional[str] = None
    studio_session_id: Optional[str] = None
    started_at: Optional[datetime] = None
    ended_at: Optional[datetime] = None
    event_count: Optional[int] = None
    step_count: Optional[int] = None
