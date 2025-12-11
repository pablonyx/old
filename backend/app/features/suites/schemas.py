from datetime import datetime
from enum import Enum
from typing import Any, Dict, List, Optional

from pydantic import BaseModel as PydanticBaseModel
from pydantic import Field, field_validator


class NotificationTriggerEnum(str, Enum):
    """When to send notifications for suite runs"""

    ON_FAILURE = "on_failure"
    ALWAYS = "always"


class BaseUrlRead(PydanticBaseModel):
    """Model for reading a base URL."""

    id: int
    url: str

    class Config:
        from_attributes = True


class ScheduleFrequencyEnum(str, Enum):
    """Frequency of suite schedule"""

    HOURLY = "hourly"
    DAILY = "daily"
    WEEKLY = "weekly"
    MONTHLY = "monthly"


class BrowserSettings(PydanticBaseModel):
    """Browser configuration settings for bot detection prevention."""

    enabled: bool = True
    userAgent: Optional[str] = Field(None, description="Custom User-Agent string")
    httpHeaders: Optional[Dict[str, str]] = Field(
        default_factory=lambda: {},
        description="Custom HTTP headers (supports variables like {{API_TOKEN}})",
    )
    chromeFlags: Optional[List[str]] = Field(
        default_factory=lambda: [], description="Additional Chrome command-line flags"
    )

    @field_validator("httpHeaders")
    @classmethod
    def validate_headers(cls, v: Optional[Dict[str, str]]) -> Dict[str, str]:
        """Ensure headers dict is always valid."""
        return v or {}

    @field_validator("chromeFlags")
    @classmethod
    def validate_flags(cls, v: Optional[List[str]]) -> List[str]:
        """Ensure flags list is always valid."""
        return v or []


class SuiteBase(PydanticBaseModel):
    """Base model for a suite."""

    name: str
    description: Optional[str] = None
    selector_type: Optional[str] = "list"  # "list" or "glob"
    selector_value: Optional[str] = None
    default_env_id: Optional[int] = None
    notifications_enabled: bool = False
    notification_trigger: NotificationTriggerEnum = NotificationTriggerEnum.ON_FAILURE
    base_url_id: Optional[int] = None
    browser_settings: Optional[BrowserSettings] = Field(default_factory=BrowserSettings)
    default_auth_module_id: Optional[int] = None
    enable_auth_module_reuse: bool = True
    auth_module_variables: Optional[Dict[str, Any]] = None
    variables: Optional[Dict[str, Dict[str, Any]]] = Field(
        default_factory=lambda: {},
        description="Suite-level variables with configuration",
    )


class SuiteCreate(SuiteBase):
    """Model for creating a new suite."""

    test_ids: Optional[List[int]] = None


class SuiteUpdate(PydanticBaseModel):
    """Model for updating a suite."""

    name: Optional[str] = None
    description: Optional[str] = Field(None, description="Suite description")
    selector_type: Optional[str] = None
    selector_value: Optional[str] = None
    default_env_id: Optional[int] = None
    notifications_enabled: Optional[bool] = None
    notification_trigger: Optional[NotificationTriggerEnum] = None
    base_url_id: Optional[int] = None
    browser_settings: Optional[BrowserSettings] = None
    default_auth_module_id: Optional[int] = None
    enable_auth_module_reuse: Optional[bool] = None
    auth_module_variables: Optional[Dict[str, Any]] = None
    variables: Optional[Dict[str, Dict[str, Any]]] = None


class SuiteListItem(PydanticBaseModel):
    """Model for a suite item in the list view."""

    id: str
    name: str
    description: Optional[str] = None
    createdAt: datetime = Field(..., alias="created_at")
    updatedAt: Optional[datetime] = Field(None, alias="updated_at")
    tags: List[str] = []
    testCount: int = Field(..., alias="test_count")
    scheduledRun: Optional[Dict[str, Any]] = Field(None, alias="scheduled_run")
    createdBy: Optional[str] = Field(None, alias="created_by")
    runCount: int = 0  # Total number of times this suite has been run
    lastRunAt: Optional[datetime] = Field(None, alias="last_run_at")
    lastRunStatus: Optional[str] = Field(
        None, alias="last_run_status"
    )  # 'success', 'failed', etc.
    lastRunDuration: Optional[int] = Field(
        None, alias="last_run_duration"
    )  # Duration in ms

    class Config:
        from_attributes = True
        allow_population_by_field_name = True


class SuiteWithInfo(PydanticBaseModel):
    """
    Model for a suite with all derived/computed information.
    Used for both list and detail endpoints.
    """

    id: int
    name: str
    description: Optional[str] = None
    createdAt: datetime = Field(..., alias="created_at")
    updatedAt: Optional[datetime] = Field(None, alias="updated_at")
    notifications_enabled: bool = False
    notification_trigger: NotificationTriggerEnum = NotificationTriggerEnum.ON_FAILURE

    # Derived fields
    tags: List[str] = []
    testCount: int = Field(..., alias="test_count")
    test_ids: List[int] = []  # Used by the detail view

    # Schedule
    scheduledRun: Optional[Dict[str, Any]] = Field(None, alias="scheduled_run")

    # Meta
    createdBy: Optional[str] = Field(None, alias="created_by")
    runCount: int = Field(0, alias="run_count")
    lastRunAt: Optional[datetime] = Field(None, alias="last_run_at")
    lastRunStatus: Optional[str] = Field(None, alias="last_run_status")
    lastRunDuration: Optional[int] = Field(None, alias="last_run_duration")
    lastRunPassedTests: Optional[int] = Field(None, alias="last_run_passed_tests")
    lastRunFailedTests: Optional[int] = Field(None, alias="last_run_failed_tests")
    lastRunTotalTests: Optional[int] = Field(None, alias="last_run_total_tests")
    lastRunId: Optional[int] = Field(None, alias="last_run_id")
    base_url: Optional[str] = Field(None, alias="base_url")
    browser_settings: Optional[Dict[str, Any]] = Field(None, alias="browser_settings")

    class Config:
        from_attributes = True
        allow_population_by_field_name = True


class ScheduleBase(PydanticBaseModel):
    """Base model for a schedule."""

    cron: str
    timezone: str = "UTC"
    active: bool = True


class ScheduleCreate(ScheduleBase):
    """Model for creating a new schedule."""


class ScheduleRead(ScheduleBase):
    """Model for reading a schedule."""

    id: int
    suite_id: int
    created_at: datetime

    class Config:
        from_attributes = True
        from_attributes = True


class SuiteRead(SuiteBase):
    """Model for reading a suite."""

    id: int
    organization_id: int
    created_by: Optional[int] = None
    created_at: datetime
    test_ids: List[int] = []
    schedule: Optional[ScheduleRead] = None
    notifications_enabled: bool = False
    notification_trigger: NotificationTriggerEnum = NotificationTriggerEnum.ON_FAILURE
    default_auth_module: Optional[Dict[str, Any]] = None  # Include auth module details
    base_url: Optional[BaseUrlRead] = None  # Include base URL details
    variables: Dict[str, Dict[str, Any]] = Field(default_factory=dict)

    class Config:
        from_attributes = True


# CI/CD Integration Schemas
class CISuiteRunRequest(PydanticBaseModel):
    """Request model for triggering a suite run from CI/CD."""

    base_url: str = Field(..., description="Base URL to run tests against")
    environment_id: Optional[int] = Field(None, description="Environment ID to use")
    ci_run_id: Optional[str] = Field(
        None, description="CI/CD run ID (e.g., GitHub Actions run ID)"
    )
    branch: Optional[str] = Field(None, description="Git branch name")
    commit: Optional[str] = Field(None, description="Git commit SHA")
    wait_for_completion: bool = Field(
        False, description="Whether to wait for suite completion"
    )


class CITestResult(PydanticBaseModel):
    """Individual test result for CI/CD response."""

    test_id: int
    test_name: str
    test_slug: str
    status: str  # "queued", "running", "completed", "failed", "aborted"
    duration_ms: Optional[int] = None
    error_message: Optional[str] = None
    error_details: Optional[Dict[str, Any]] = None
    steps_total: Optional[int] = None
    steps_passed: Optional[int] = None
    steps_failed: Optional[int] = None
    run_url: Optional[str] = None  # URL to view the test run


class CISuiteRunStatus(PydanticBaseModel):
    """Status response for CI/CD suite run polling."""

    suite_run_id: str
    suite_name: str
    status: str  # "queued", "running", "completed", "failed", "aborted"
    started_at: Optional[datetime] = None
    ended_at: Optional[datetime] = None
    duration_ms: Optional[int] = None
    total_tests: int
    passed_tests: int
    failed_tests: int
    running_tests: int
    queued_tests: int
    tests: List[CITestResult]
    run_url: Optional[str] = None  # URL to view the suite run in dashboard

    class Config:
        json_encoders = {datetime: lambda v: v.isoformat() if v else None}


class CISuiteRunResponse(PydanticBaseModel):
    """Initial response when triggering a CI/CD suite run."""

    suite_run_id: str
    suite_name: str
    status: str
    message: str
    poll_url: str  # URL to poll for status
    run_url: str  # URL to view in dashboard
