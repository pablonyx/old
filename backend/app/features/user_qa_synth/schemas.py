"""Pydantic schemas for User Flows."""

from datetime import datetime
from typing import Any, Dict, List, Optional
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class FlowStep(BaseModel):
    """A single step in a user flow."""

    action: str = Field(..., description="Action type (click, type, navigate, etc)")
    selector: Optional[str] = Field(None, description="Element selector hint")
    value: Optional[str] = Field(None, description="Value for input actions")
    hint: str = Field(..., description="Human-readable description of the step")


class UserFlowCreate(BaseModel):
    """Schema for creating a user flow."""

    title: str = Field(..., description="Flow title")
    description: str = Field(..., description="Flow description")
    steps: List[FlowStep] = Field(..., description="Flow steps")
    confidence_score: float = Field(default=0.8, ge=0.0, le=1.0)


class UserFlowUpdate(BaseModel):
    """Schema for updating a user flow."""

    title: Optional[str] = None
    description: Optional[str] = None
    steps: Optional[List[FlowStep]] = None
    confidence_score: Optional[float] = Field(None, ge=0.0, le=1.0)


class UserFlowRead(BaseModel):
    """Schema for reading a user flow."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    scout_run_id: UUID
    suite_id: Optional[int] = None
    title: str
    description: str
    steps_json: List[Dict[str, Any]]
    source_test_ids: Optional[List[int]] = None
    step_count: Optional[int] = None
    confidence_score: float
    created_at: datetime
    updated_at: datetime


class FlowSynthesisRequest(BaseModel):
    """Request to synthesize flows from a scout run."""

    scout_run_id: UUID
    max_flows: int = Field(default=20, ge=1, le=50)
    min_confidence: float = Field(default=0.7, ge=0.0, le=1.0)
