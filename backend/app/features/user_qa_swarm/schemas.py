"""Pydantic schemas for Swarm execution."""

from datetime import datetime
from typing import Any, Dict, List, Optional
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from backend.app.features.user_qa_swarm.models import FlowRunStatus, PersonaType


class FlowRunCreate(BaseModel):
    """Schema for creating a flow run."""

    user_flow_id: UUID
    persona: PersonaType
    swarm_job_id: Optional[UUID] = None


class FlowRunRead(BaseModel):
    """Schema for reading a flow run."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    user_flow_id: UUID
    swarm_job_id: Optional[UUID]
    persona: PersonaType
    status: FlowRunStatus
    duration_ms: Optional[int]
    steps_completed: int
    rage_click_count: int
    error_count: int
    completed_iterations: int = 0
    total_iterations: Optional[int] = None
    first_error_step: Optional[int]
    first_error_message: Optional[str]
    started_at: Optional[datetime]
    ended_at: Optional[datetime]
    created_at: datetime


class SwarmExecutionRequest(BaseModel):
    """Request to execute flows with swarm."""

    flow_ids: List[UUID] = Field(..., description="List of flow IDs to execute")
    personas: List[PersonaType] = Field(
        default_factory=lambda: list(PersonaType),
        description="Personas to use (defaults to all)",
    )
    agent_count: int = Field(
        default=25, ge=1, le=100, description="Number of agents per persona"
    )


class FlowSuccessMatrix(BaseModel):
    """Success matrix showing results per flow and persona."""

    flows: List[Dict[str, Any]] = Field(..., description="Flow information")
    personas: List[str] = Field(..., description="Persona names")
    matrix: Dict[str, Dict[str, Dict[str, Any]]] = Field(
        ..., description="Success data by flow_id and persona"
    )


class BugSummary(BaseModel):
    """Summary of a discovered bug."""

    id: str = Field(..., description="Bug hash/ID")
    flow_title: str
    persona: str
    url: str
    error_message: str
    severity: str
    occurrence_count: int
    first_seen: datetime
    last_seen: datetime
