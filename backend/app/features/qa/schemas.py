"""Pydantic schemas for suite-scoped QA functionality."""

from datetime import datetime
from enum import Enum
from typing import Any, Dict, List, Optional
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from backend.app.features.suites.schemas import SuiteWithInfo
from backend.app.features.swarm.models import BugSeverityEnum, SwarmJobStatusEnum
from backend.app.features.user_qa_swarm.models import PersonaType


class QASuiteMetrics(BaseModel):
    """QA metrics for a suite."""

    suite_id: int
    flow_count: int = 0
    active_swarms: int = 0
    total_bugs: int = 0
    critical_bugs: int = 0
    high_bugs: int = 0
    last_qa_run: Optional[datetime] = None
    success_rate: Optional[float] = None


class QASuiteListResponse(BaseModel):
    """Response for listing suites with QA metrics."""

    suites: List[SuiteWithInfo]
    metrics: Dict[int, QASuiteMetrics]  # Keyed by suite_id


class FlowWithMetrics(BaseModel):
    """User flow with execution metrics."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    title: str
    description: str
    step_count: Optional[int] = None
    source_test_ids: Optional[List[int]] = None
    created_at: datetime
    last_run_at: Optional[datetime] = None
    success_rate: Optional[float] = None
    avg_duration_ms: Optional[int] = None


class ActiveSwarmRun(BaseModel):
    """Active swarm run information."""

    swarm_job_id: UUID
    flow_title: str
    flow_id: UUID
    status: SwarmJobStatusEnum
    progress_percent: float
    completed_iterations: int
    total_iterations: int
    bugs_found: int
    duration_minutes: int
    started_at: datetime


class CompletedSwarmRun(BaseModel):
    """Completed swarm run information."""

    swarm_job_id: UUID
    flow_ids: List[str]
    status: SwarmJobStatusEnum
    total_iterations: int
    bugs_found: int
    duration_minutes: int
    started_at: datetime
    finished_at: datetime
    success_rate: float


class BugWithContext(BaseModel):
    """Bug report with suite and flow context."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    flow_id: Optional[UUID]
    flow_title: Optional[str] = None
    severity: BugSeverityEnum
    description: str
    url: str
    occurrence_count: int
    error_type: Optional[str]
    assigned_to_user_id: Optional[int]
    assigned_to_name: Optional[str] = None
    first_seen_at: datetime
    last_seen_at: Optional[datetime] = None


class QASuiteDashboard(BaseModel):
    """Complete dashboard data for a suite."""

    suite: SuiteWithInfo
    metrics: QASuiteMetrics
    recent_flows: List[FlowWithMetrics]
    active_swarms: List[ActiveSwarmRun]
    recent_completed_swarms: List[CompletedSwarmRun]
    recent_bugs: List[BugWithContext]


class FlowDiscoveryRequest(BaseModel):
    """Request to discover flows for a suite."""

    suite_id: int
    test_ids: Optional[List[int]] = Field(
        None, description="Specific test IDs to analyze (defaults to all suite tests)"
    )
    max_flows: int = Field(default=20, ge=1, le=50)
    min_confidence: float = Field(default=0.7, ge=0.0, le=1.0)
    auth_module_id: Optional[int] = Field(
        None, description="Auth module ID to use for flow discovery"
    )
    auth_module_variables: Optional[Dict[str, Any]] = Field(
        None, description="Variables to use with the auth module"
    )


class SuiteSwarmRequest(BaseModel):
    """Request to run swarm for suite flows."""

    flow_ids: List[UUID] = Field(..., description="Flow IDs to execute")
    personas: List[PersonaType] = Field(
        default_factory=lambda: list(PersonaType),
        description="Personas to use (defaults to all)",
    )
    iterations_per_flow: int = Field(
        default=50, ge=10, le=200, description="Iterations per flow"
    )
    auth_module_id: Optional[int] = Field(
        None, description="Auth module ID to use for swarm execution"
    )
    auth_module_variables: Optional[Dict[str, Any]] = Field(
        None, description="Variables to use with the auth module"
    )


class BugAssignRequest(BaseModel):
    """Request to assign a bug to a user."""

    user_id: int


class BugUpdateRequest(BaseModel):
    """Request to update bug information."""

    severity: Optional[BugSeverityEnum] = None
    assigned_to_user_id: Optional[int] = None
    error_type: Optional[str] = None
    step_info: Optional[Dict[str, Any]] = None


class FlowStatus(str, Enum):
    """Status of a flow."""
    
    active = "active"
    archived = "archived"


class QAFlowFilter(BaseModel):
    """Filter parameters for QA flows."""
    
    suite_ids: Optional[List[int]] = Field(None, description="Filter by suite IDs")
    confidence_min: Optional[float] = Field(None, ge=0.0, le=1.0, description="Minimum confidence score")
    status: Optional[FlowStatus] = Field(None, description="Flow status filter")
    search: Optional[str] = Field(None, description="Search term for flow name/description")


class QAFlowWithMetrics(BaseModel):
    """QA flow with execution metrics and suite info."""
    
    model_config = ConfigDict(from_attributes=True)
    
    id: UUID
    title: str
    description: str
    suite_id: Optional[int]
    suite_name: Optional[str] = None
    confidence_score: float
    step_count: Optional[int] = None
    created_at: datetime
    last_run_at: Optional[datetime] = None
    success_rate: Optional[float] = None
    avg_duration_ms: Optional[int] = None


class QAFlowsResponse(BaseModel):
    """Response for listing all QA flows."""
    
    flows: List[QAFlowWithMetrics]
    total_count: int
    page: int = Field(description="Current page (0-based)")
    page_size: int = Field(description="Items per page")
    total_pages: int = Field(description="Total number of pages")


class ActiveScoutRun(BaseModel):
    """Active scout run information."""
    
    model_config = ConfigDict(from_attributes=True)
    
    id: UUID
    entry_url: str
    status: str
    progress_percent: float
    pages_explored: int
    flows_discovered: int
    started_at: datetime
    suite_id: Optional[int] = None
    suite_name: Optional[str] = None


class ActiveSwarmExecution(BaseModel):
    """Active swarm execution information."""
    
    model_config = ConfigDict(from_attributes=True)
    
    id: UUID
    flow_count: int
    agent_count: int
    status: SwarmJobStatusEnum
    progress_percent: float
    bugs_found: int
    started_at: datetime
    suite_id: Optional[int] = None
    suite_name: Optional[str] = None


class QAExecutionsResponse(BaseModel):
    """Response for QA executions tab."""
    
    active_scouts: List[ActiveScoutRun]
    active_swarms: List[ActiveSwarmExecution]
    recent_scouts: List[ActiveScoutRun]
    recent_swarms: List[CompletedSwarmRun]
