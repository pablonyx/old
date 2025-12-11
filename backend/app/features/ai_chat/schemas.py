"""Schemas for AI chat feature."""

from datetime import datetime
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, Field


class StartChatRequest(BaseModel):
    """Request to start a new chat session."""

    studio_session_id: str
    test_id: Optional[int] = None
    initial_message: Optional[str] = None  # Initial message for chat
    # Test generation fields
    task_type: Optional[str] = None  # "test_generation", "chat", etc.
    goal: Optional[str] = None  # Goal for test generation
    base_url: Optional[str] = None  # Base URL for test generation
    mode: Optional[str] = None  # "test_generation", "recon", "edge_case"
    auth_module_id: Optional[int] = None  # Auth module to use


class StartChatResponse(BaseModel):
    """Response from starting a chat session."""

    job_id: str = Field(..., description="Unique chat session job ID")
    ws_url: str = Field(..., description="WebSocket URL to connect to for chat")
    message: Optional[str] = Field(None, description="Optional status message")


class ChatMessage(BaseModel):
    """A single chat message."""

    id: str
    role: str = Field(..., description="user, assistant, system, or action")
    content: str
    timestamp: datetime
    metadata: Optional[Dict[str, Any]] = None


class ChatEvent(BaseModel):
    """Event sent over WebSocket."""

    event: str = Field(..., description="Event type")
    data: Optional[Dict[str, Any]] = None
    timestamp: datetime = Field(default_factory=datetime.utcnow)


class UserChatMessage(BaseModel):
    """Message from user to agent."""

    type: str = Field("user_message")
    text: str
    context: Optional[Dict[str, Any]] = Field(None, description="Additional context")


class AgentChatMessage(BaseModel):
    """Message from agent to user."""

    type: str = Field("agent_message")
    content: str
    thinking: Optional[bool] = Field(
        False, description="Whether agent is still thinking"
    )


class StepAddedEvent(BaseModel):
    """Event when a step is added."""

    type: str = Field("step_added")
    step: Dict[str, Any]
    step_index: int


class AgentActionPreview(BaseModel):
    """Preview of action agent is about to take."""

    type: str = Field("action_preview")
    action: str
    details: Optional[Dict[str, Any]] = None


class ClarificationRequest(BaseModel):
    """Request for clarification from user."""

    type: str = Field("clarification_needed")
    question: str
    options: Optional[List[str]] = None
    context: Optional[str] = None
