from datetime import datetime
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, ConfigDict

from backend.app.core.schemas import StepStatus, StepType
from backend.app.features.runs.models import Run, RunStatus, RunTrigger


# Base schemas for StepResult
class StepResultBase(BaseModel):
    order: int
    action_id: Optional[str] = None
    status: StepStatus
    verb: Optional[StepType] = None  # Step type/verb
    error_message: Optional[str] = None


class StepResultCreate(BaseModel):
    """Schema for creating a step result."""

    run_id: str
    order: int
    action_id: Optional[str] = None
    status: StepStatus
    verb: Optional[StepType] = None  # Step type/verb
    description: Optional[str] = None  # New field for step description
    error_message: Optional[str] = None
    error_details: Optional[
        Dict[str, Any]
    ] = None  # New field for detailed error information
    assertion_result: Optional[Dict[str, Any]] = None  # New field for assertion details
    element_info: Optional[Dict[str, Any]] = None  # New field for element context
    started_at: Optional[datetime] = None
    ended_at: Optional[datetime] = None
    duration_ms: Optional[int] = None  # Duration in milliseconds
    stored_vars: Optional[Dict[str, Any]] = None  # Variables stored during execution
    # Natural Language execution fields
    agent_reasoning: Optional[str] = None
    is_nl_generated: bool = False
    iteration_number: Optional[int] = None


class StepResultUpdate(BaseModel):
    """Schema for updating a step result."""

    status: Optional[StepStatus] = None
    error_message: Optional[str] = None
    error_details: Optional[Dict[str, Any]] = None
    assertion_result: Optional[Dict[str, Any]] = None
    element_info: Optional[Dict[str, Any]] = None
    ended_at: Optional[datetime] = None


class StepResultOut(BaseModel):
    """Schema for outputting a step result."""

    id: str
    run_id: str
    order: int
    action_id: Optional[str] = None
    status: StepStatus
    verb: Optional[StepType] = None  # Step type/verb
    description: Optional[str] = None  # New field for step description
    error_message: Optional[str] = None
    error_details: Optional[Dict[str, Any]] = None
    assertion_result: Optional[Dict[str, Any]] = None
    element_info: Optional[Dict[str, Any]] = None
    started_at: Optional[datetime] = None
    ended_at: Optional[datetime] = None
    # Natural Language execution fields
    agent_reasoning: Optional[str] = None
    is_nl_generated: bool = False
    iteration_number: Optional[int] = None
    created_at: datetime
    updated_at: datetime

    class Config:
        from_attributes = True


class StepResultRead(StepResultBase):
    id: int
    run_id: str
    description: Optional[str] = None  # New field for step description
    started_at: Optional[datetime] = None
    ended_at: Optional[datetime] = None
    duration_ms: Optional[int] = None
    artifact_id: Optional[int] = None
    stored_vars: Optional[Dict[str, Any]] = None  # Variables stored during execution
    created_at: Optional[datetime] = None
    model_config = ConfigDict(from_attributes=True)


# Base schemas for SuiteRun
class SuiteRunBase(BaseModel):
    suite_id: Optional[int] = None
    trigger: RunTrigger
    environment_id: Optional[int] = None
    base_url_override: Optional[str] = None  # NEW – optional absolute base URL for CI
    ci_meta: Optional[Dict[str, Any]] = None


class SuiteRunCreate(SuiteRunBase):
    status: RunStatus = RunStatus.queued
    started_at: Optional[datetime] = None


class SuiteRunUpdate(BaseModel):
    status: Optional[RunStatus] = None
    ended_at: Optional[datetime] = None


class SuiteRunListItem(BaseModel):
    id: str
    suite_id: Optional[int] = None
    trigger: RunTrigger
    status: RunStatus
    started_at: Optional[datetime] = None
    ended_at: Optional[datetime] = None
    created_at: datetime
    # Calculated fields
    duration_ms: Optional[int] = None
    total_tests: int
    passed_tests: int
    failed_tests: int
    # Error summary for failed suite runs
    error_summary: Optional[str] = None  # NEW: Concise error description

    class Config:
        from_attributes = True


class SuiteRunWithDetails(SuiteRunListItem):
    """Suite run with additional suite information for display."""

    suite_name: Optional[str] = None
    suite_description: Optional[str] = None

    class Config:
        from_attributes = True


class SuiteRunRead(SuiteRunListItem):
    environment_id: Optional[int] = None
    created_by_id: Optional[int] = None
    ci_meta: Optional[Dict[str, Any]] = None
    # Will include runs when needed

    class Config:
        from_attributes = True


# Enhanced Run schemas with new fields
class RunBase(BaseModel):
    organization_id: int
    test_version_id: Optional[int] = None
    trigger: RunTrigger
    environment_id: Optional[int] = None
    ci_meta: Optional[Dict[str, Any]] = None
    suite_run_id: Optional[str] = None  # New field


class RunCreate(RunBase):
    status: RunStatus = RunStatus.queued
    user_id: Optional[int] = None
    started_at: Optional[datetime] = None
    # Scenario support
    scenario_index: Optional[int] = None
    scenario_name: Optional[str] = None
    scenario_data: Optional[Dict[str, Any]] = None
    # Natural language execution
    execution_mode: Optional[str] = None


class RunUpdate(BaseModel):
    status: Optional[RunStatus] = None
    ended_at: Optional[datetime] = None
    duration_ms: Optional[int] = None  # New field
    artefacts_url: Optional[str] = None  # URL to artefacts bundle
    runner_task_arn: Optional[str] = None  # Task ARN for tracking
    frames_url: Optional[str] = None  # NEW: URL to frames directory
    timeline_url: Optional[str] = None  # NEW: URL to timeline.json
    rrweb_url: Optional[str] = None  # URL to rrweb recording data


class RunListItem(BaseModel):
    id: str
    test_version_id: Optional[int] = None
    trigger: RunTrigger
    status: RunStatus
    started_at: Optional[datetime] = None
    ended_at: Optional[datetime] = None
    duration_ms: Optional[int] = None  # New field
    created_at: datetime
    # For consistency with existing code
    steps_total: Optional[int] = None
    steps_passed: Optional[int] = None
    steps_failed: Optional[int] = None
    suite_run_id: Optional[str] = None  # New field
    # Scenario support
    scenario_index: Optional[int] = None
    scenario_name: Optional[str] = None
    # Test information
    test_name: Optional[str] = None  # NEW: Name of the test
    # Natural language execution
    execution_mode: Optional[str] = None
    # Platform error tracking
    platform_error: Optional[str] = None
    platform_error_details: Optional[Dict[str, Any]] = None
    # Error summary for failed runs
    error_summary: Optional[str] = None  # NEW: Concise error description

    class Config:
        from_attributes = True


class RunRead(RunListItem):
    organization_id: int
    environment_id: Optional[int] = None
    user_id: Optional[int] = None
    devtools_url: Optional[str] = None
    logs_url: Optional[str] = None  # URL to logs
    network_url: Optional[str] = None  # URL to network events
    artefacts_url: Optional[str] = None  # URL to artefacts bundle
    frames_url: Optional[str] = None  # NEW: URL to frames directory
    timeline_url: Optional[str] = None  # NEW: URL to timeline.json
    rrweb_url: Optional[str] = None  # URL to rrweb recording data
    ci_meta: Optional[Dict[str, Any]] = None
    suite_id: Optional[int] = None
    runner_task_arn: Optional[str] = None
    step_results: Optional[List[StepResultRead]] = None
    # New fields for better clarity
    test_name: Optional[str] = None
    test_slug: Optional[str] = None
    step_summary: Optional[
        str
    ] = None  # e.g., "5/5 steps passed" or "Failed at: Click Submit"
    # Scenario data for display
    scenario_data: Optional[Dict[str, Any]] = None
    # AI Failover fields
    is_regeneration: Optional[bool] = False
    parent_run_id: Optional[str] = None

    # AI failure analysis
    ai_failure_analysis: Optional[Dict[str, Any]] = None

    model_config = ConfigDict(from_attributes=True)

    @classmethod
    def from_db(cls, db_obj: Run) -> "RunRead":
        """Convert a Run SA instance (with .step_results loaded)
        into a Pydantic DTO that tolerates ORM objects."""
        return cls.model_validate(
            db_obj,
            from_attributes=True,
            # update={
            #     "step_results": [
            #         StepResultRead.model_validate(sr, from_attributes=True)
            #         for sr in getattr(db_obj, "step_results", [])
            #     ]
            # },
        )


# Schema to use when returning Run with embedded StepResults
class RunWithStepResults(RunRead):
    step_results: List[StepResultRead] = []

    class Config:
        from_attributes = True


# Schema for API requests to create a test run
class RunRequestPayload(BaseModel):
    """Request body for creating a new background run for a single test."""

    environment_id: Optional[int] = None
    base_url_override: Optional[str] = None  # NEW
    trigger: RunTrigger = RunTrigger.manual
    ci_meta: Optional[Dict[str, Any]] = None
    skip_auth_module: bool = (
        False  # NEW: Skip auth module execution (e.g., when running as dependency)
    )
    scenario_table_id: Optional[
        int
    ] = None  # NEW: Run test with scenarios from organizational table
    expand_scenarios: bool = True  # NEW: Whether to expand scenarios into multiple runs
    # Note: Frontend now runs dependencies directly via WebSocket for better UX,
    # but this flag is kept for backend-initiated runs where auth skipping is needed

    # Execution context for controlling runner behavior (e.g., typing speed)
    execution_context: Optional[Dict[str, Any]] = None


# New schemas for replay functionality
class ScreenshotInfo(BaseModel):
    stepId: str
    beforeUrl: Optional[str] = None
    afterUrl: Optional[str] = None


class NetworkEntry(BaseModel):
    timestamp: datetime
    method: str
    url: str
    status: Optional[int] = None
    duration: Optional[int] = None
    size: Optional[int] = None


class ConsoleEntry(BaseModel):
    timestamp: datetime
    level: str
    message: str
    data: Optional[Dict[str, Any]] = None


class StepReplayData(BaseModel):
    stepId: str
    actionId: str
    type: str
    status: str
    description: Optional[str] = None  # New field for step description
    startTime: datetime
    endTime: datetime
    duration: int
    screenshots: ScreenshotInfo
    consoleLogsCount: int
    networkRequestsCount: int
    # Error and debugging fields
    error: Optional[str] = None  # Basic error message
    errorDetails: Optional[Dict[str, Any]] = None  # Full error context
    assertionResult: Optional[Dict[str, Any]] = None  # Assertion details
    elementInfo: Optional[Dict[str, Any]] = None  # Element details
    storedVars: Optional[Dict[str, Any]] = None  # Variables at this step


class ReplayManifest(BaseModel):
    runId: str
    recordedAt: datetime
    stepsCount: int
    steps: List[StepReplayData]
    consoleUrl: str
    networkUrl: str
    screenshotsBaseUrl: str
    # NEW: Frame replay fields
    hasFrames: bool = False
    framesUrl: Optional[str] = None
    timelineUrl: Optional[str] = None


# NEW: Frame replay schemas
class FrameManifest(BaseModel):
    frameRate: int
    totalFrames: int
    duration: int  # in milliseconds
    startTime: int  # Unix timestamp
    framesBaseUrl: str


class TimelineEntry(BaseModel):
    timestamp: int  # Relative to start in milliseconds
    frameNumber: int
    type: str  # 'step_start', 'step_end', 'network', 'console'
    data: Dict[str, Any]


class ReplayTimeline(BaseModel):
    runId: str
    entries: List[TimelineEntry]
    frameManifest: FrameManifest
