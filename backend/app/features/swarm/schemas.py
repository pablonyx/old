from datetime import datetime
from typing import Any, Dict, List, Optional
from uuid import UUID

from pydantic import BaseModel, ConfigDict

from backend.app.features.swarm.models import (
    BugEvidenceTypeEnum,
    BugSeverityEnum,
    SwarmJobStatusEnum,
)


# SwarmJob schemas
class SwarmJobCreate(BaseModel):
    base_url: str
    agent_count: int
    suite_id: Optional[int] = None
    flow_ids: Optional[List[str]] = None


class SwarmJobUpdate(BaseModel):
    status: Optional[SwarmJobStatusEnum] = None
    page_catalog: Optional[List[Dict[str, Any]]] = None
    started_at: Optional[datetime] = None
    finished_at: Optional[datetime] = None


class SwarmJobRead(BaseModel):
    id: UUID
    organization_id: int
    suite_id: Optional[int] = None
    base_url: str
    agent_count: int
    status: SwarmJobStatusEnum
    flow_ids: Optional[List[str]] = None
    page_catalog: Optional[List[Dict[str, Any]]] = None
    started_at: Optional[datetime] = None
    finished_at: Optional[datetime] = None
    created_at: datetime
    updated_at: datetime
    bug_reports: Optional[List["BugReportRead"]] = []

    model_config = ConfigDict(from_attributes=True)


# BugReport schemas
class BugReportCreate(BaseModel):
    agent_name: str
    url: str
    description: str
    severity: BugSeverityEnum
    reproduction_steps: List[str]


class BugReportRead(BaseModel):
    id: UUID
    swarm_job_id: UUID
    suite_id: Optional[int] = None
    flow_id: Optional[UUID] = None
    assigned_to_user_id: Optional[int] = None
    agent_name: str
    url: str
    description: str
    severity: BugSeverityEnum
    occurrence_count: int = 1
    error_type: Optional[str] = None
    step_info: Optional[Dict[str, Any]] = None
    reproduction_steps: List[str]
    first_seen_at: datetime
    created_at: datetime
    updated_at: datetime
    bug_evidence: Optional[List["BugEvidenceRead"]] = []

    model_config = ConfigDict(from_attributes=True)


# BugEvidence schemas
class BugEvidenceCreate(BaseModel):
    bug_report_id: UUID
    type: BugEvidenceTypeEnum
    url: str
    meta: Optional[Dict[str, Any]] = None


class BugEvidenceRead(BaseModel):
    id: UUID
    bug_report_id: UUID
    type: BugEvidenceTypeEnum
    url: str
    meta: Optional[Dict[str, Any]] = None
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


# Response models for endpoints that were returning Dict[str, Any]


class CreateBugReportResponse(BaseModel):
    """Response from creating a bug report."""

    id: str
    success: bool


# Forward references
SwarmJobRead.model_rebuild()
BugReportRead.model_rebuild()
