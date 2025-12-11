"""Pydantic schemas for Scout runs."""

from datetime import datetime
from typing import Optional
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, HttpUrl

from backend.app.features.user_qa_scout.models import ScoutRunStatus


class ScoutRunCreate(BaseModel):
    """Schema for creating a new scout run."""

    entry_url: HttpUrl = Field(..., description="Starting URL for the scout")
    max_pages: int = Field(
        default=200, ge=1, le=500, description="Maximum pages to explore"
    )


class ScoutRunUpdate(BaseModel):
    """Schema for updating a scout run."""

    status: Optional[ScoutRunStatus] = None
    pages_discovered: Optional[int] = None
    events_captured: Optional[int] = None
    log_url: Optional[str] = None
    error_message: Optional[str] = None
    started_at: Optional[datetime] = None
    ended_at: Optional[datetime] = None


class ScoutRunRead(BaseModel):
    """Schema for reading a scout run."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    organization_id: int
    entry_url: str
    status: ScoutRunStatus
    pages_discovered: int
    events_captured: int
    max_pages: int
    log_url: Optional[str]
    error_message: Optional[str]
    started_at: Optional[datetime]
    ended_at: Optional[datetime]
    created_at: datetime
    updated_at: datetime


class ScoutRunProgress(BaseModel):
    """WebSocket message for scout run progress."""

    run_id: UUID
    status: ScoutRunStatus
    pages_discovered: int
    events_captured: int
    current_url: Optional[str] = None
    message: Optional[str] = None
