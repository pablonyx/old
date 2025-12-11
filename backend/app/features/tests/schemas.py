from datetime import datetime
from enum import Enum
from typing import Any, Dict, List, Literal, Optional
from uuid import UUID

from pydantic import BaseModel, Field, validator

from backend.app.core.schemas import StepType


class RunStatusEnum(str, Enum):
    """Status of a test run."""

    SUCCESS = "success"
    FAILED = "failed"
    FLAKY = "flaky"  # Some runs pass, some fail
    NOT_RUN = "not_run"


class ExecutionMode(str, Enum):
    """Execution mode for test cases."""

    STEPS = "steps"
    NATURAL_LANGUAGE = "natural_language"


# ────────────────────────────────────────────────────────────────────────────
#  File schemas
# ────────────────────────────────────────────────────────────────────────────
class FileRead(BaseModel):
    """Model for reading a file."""

    id: str  # FileLibrary uses UUID
    filename: str = Field(..., alias="file_name")
    content_type: str
    size: int = Field(..., alias="size_bytes")
    created_at: datetime
    organization_id: int

    @validator("id", pre=True)
    def convert_uuid_to_str(cls, v: Any) -> str:
        if isinstance(v, UUID):
            return str(v)
        return str(v)

    class Config:
        from_attributes = True
        allow_population_by_field_name = True


# ────────────────────────────────────────────────────────────────────────────
#  Base URL schemas
# ────────────────────────────────────────────────────────────────────────────
class BaseUrlBase(BaseModel):
    """Base model for a base URL."""

    url: str


class BaseUrlCreate(BaseUrlBase):
    """Model for creating a new base URL."""

    pass


class BaseUrlUpdate(BaseModel):
    """Model for updating a base URL."""

    url: Optional[str] = None


class BaseUrlRead(BaseUrlBase):
    """Model for reading a base URL."""

    id: int
    organization_id: int
    created_at: datetime

    class Config:
        from_attributes = True


class StepBase(BaseModel):
    """Base model for a test step."""

    type: StepType
    payload: Dict[str, Any]


class StepCreate(StepBase):
    """Model for creating a new step."""

    order: int


class StepRead(StepBase):
    """Model for reading a step."""

    id: int
    version_id: int
    order: int

    class Config:
        from_attributes = True


class TestCaseBase(BaseModel):
    """Base model for a test case."""

    slug: str
    name: str
    description: Optional[str] = None
    business_logic_description: Optional[str] = None
    default_tags: Optional[List[str]] = None
    suite_id: int  # Now required - tests must belong to a suite
    auth_module_id: Optional[int] = None
    expected_redirect_url: Optional[str] = None
    login_start_url: Optional[str] = None
    execution_mode: ExecutionMode = ExecutionMode.STEPS


class TestCaseCreate(TestCaseBase):
    """Model for creating a new test case."""

    is_auth_module: bool = False
    is_step_module: bool = False
    step_module_params: Optional[Dict[str, Any]] = Field(
        None, description="Parameter schema for step modules"
    )
    is_setup_module: bool = False
    is_teardown_module: bool = False
    dependency_ids: List[int] = []
    file_ids: Optional[List[str]] = Field(
        default_factory=lambda: [],
        description="List of file IDs to associate with this test",
    )

    # Development branch test fields
    is_dev_branch_test: bool = False


class TestCaseUpdate(BaseModel):
    """Model for updating a test case."""

    name: Optional[str] = None
    description: Optional[str] = None
    business_logic_description: Optional[str] = None
    default_tags: Optional[List[str]] = None
    suite_id: Optional[int] = None  # Allow changing suite
    auth_module_id: Optional[int] = None
    expected_redirect_url: Optional[str] = None
    login_start_url: Optional[str] = None
    execution_mode: Optional[ExecutionMode] = None
    is_auth_module: Optional[bool] = None
    is_step_module: Optional[bool] = None
    step_module_params: Optional[Dict[str, Any]] = Field(
        None, description="Parameter schema for step modules"
    )
    is_setup_module: Optional[bool] = None
    is_teardown_module: Optional[bool] = None
    dependency_ids: Optional[List[int]] = None
    file_ids: Optional[List[str]] = Field(
        None, description="List of file IDs to associate with this test"
    )

    # Development branch test fields
    is_dev_branch_test: Optional[bool] = None

    # Scenario table fields
    scenario_table_enabled: Optional[bool] = None
    scenario_table_columns: Optional[List[Dict[str, Any]]] = None
    scenario_table_data: Optional[List[Dict[str, Any]]] = None


class DevBranchConfig(BaseModel):
    """Configuration for development branch tests."""

    is_dev_branch_test: bool


class TestVersionBase(BaseModel):
    """Base model for a test version."""

    branch: str = "main"
    yaml_blob: str


class TestVersionCreate(TestVersionBase):
    """Model for creating a new test version."""

    slug: Optional[str] = None
    name: str
    description: Optional[str] = None
    business_logic_description: Optional[str] = None
    steps: List[StepCreate]


class TestVersionRead(TestVersionBase):
    """Model for reading a test version."""

    id: int
    test_id: int
    version_int: int
    author_id: Optional[int] = None
    created_at: datetime
    steps: List[StepRead] = []

    class Config:
        from_attributes = True


class TestDependencyInfo(BaseModel):
    """Schema for test dependency information."""

    id: int
    name: str
    slug: str
    is_auth_module: bool
    auth_module_id: Optional[int] = None

    model_config = {"from_attributes": True}


class FileLibraryReference(BaseModel):
    """Schema for file library reference."""

    file: FileRead

    model_config = {"from_attributes": True}


class TestCaseRead(TestCaseBase):
    """Model for reading a test case."""

    id: int
    organization_id: int
    slug: str
    first_saved_at: Optional[datetime] = None
    base_url: Optional[BaseUrlRead] = None
    auth_module: Optional["TestCaseRead"] = None
    is_auth_module: bool = False
    is_step_module: bool = False
    step_module_params: Optional[Dict[str, Any]] = None
    is_setup_module: bool = False
    is_teardown_module: bool = False
    dependencies: List[TestDependencyInfo] = []
    dependents_count: int = 0
    created_at: datetime
    updated_at: Optional[datetime] = None
    file_references: List[FileLibraryReference] = []

    # Scenario table fields
    scenario_table_enabled: bool = False
    scenario_table_columns: Optional[List[Dict[str, Any]]] = None
    scenario_table_data: Optional[List[Dict[str, Any]]] = None

    # Development branch test fields
    is_dev_branch_test: bool = False
    expected_redirect_url: Optional[str] = None
    login_start_url: Optional[str] = None

    model_config = {"from_attributes": True}

    @classmethod
    def from_orm(cls, obj: Any) -> "TestCaseRead":
        """Custom from_orm to handle nested relationships."""
        # Convert dependencies to TestDependencyInfo instances
        dependencies = []
        if hasattr(obj, "dependencies"):
            for dep in obj.dependencies:
                dependencies.append(
                    TestDependencyInfo(
                        id=dep.id,
                        name=dep.name,
                        slug=dep.slug,
                        is_auth_module=dep.is_auth_module,
                        auth_module_id=dep.auth_module_id,
                    )
                )

        # Convert file_references to FileLibraryReference instances
        file_references = []
        if hasattr(obj, "file_references"):
            for ref in obj.file_references:
                if ref.file:
                    file_references.append(
                        FileLibraryReference(
                            file=FileRead(
                                id=str(ref.file.id),
                                file_name=ref.file.file_name,
                                content_type=ref.file.content_type,
                                size_bytes=ref.file.size_bytes,
                                created_at=ref.file.created_at,
                                organization_id=ref.file.organization_id,
                            )
                        )
                    )

        # Handle auth_module recursively if present
        auth_module = None
        if hasattr(obj, "auth_module") and obj.auth_module:
            auth_module = TestCaseRead(
                id=obj.auth_module.id,
                organization_id=obj.auth_module.organization_id,
                slug=obj.auth_module.slug,
                name=obj.auth_module.name,
                description=obj.auth_module.description,
                business_logic_description=obj.auth_module.business_logic_description,
                default_tags=obj.auth_module.default_tags or [],
                suite_id=obj.auth_module.suite_id,
                auth_module_id=obj.auth_module.auth_module_id,
                first_saved_at=obj.auth_module.first_saved_at,
                # Get base_url from auth_module's suite relationship
                base_url=BaseUrlRead.model_validate(obj.auth_module.suite.base_url)
                if hasattr(obj.auth_module, "suite")
                and obj.auth_module.suite
                and hasattr(obj.auth_module.suite, "base_url")
                and obj.auth_module.suite.base_url
                else None,
                auth_module=None,  # Avoid infinite recursion
                is_auth_module=obj.auth_module.is_auth_module,
                is_step_module=obj.auth_module.is_step_module,
                step_module_params=obj.auth_module.step_module_params,
                is_setup_module=obj.auth_module.is_setup_module,
                is_teardown_module=obj.auth_module.is_teardown_module,
                dependencies=[],  # Don't recursively load dependencies
                dependents_count=0,
                created_at=obj.auth_module.created_at,
                updated_at=getattr(obj.auth_module, "updated_at", None),
                file_references=[],  # Don't recursively load file references
                scenario_table_enabled=obj.auth_module.scenario_table_enabled,
                scenario_table_columns=obj.auth_module.scenario_table_columns,
                scenario_table_data=obj.auth_module.scenario_table_data,
                is_dev_branch_test=obj.auth_module.is_dev_branch_test,
                expected_redirect_url=obj.auth_module.expected_redirect_url,
                login_start_url=obj.auth_module.login_start_url,
                execution_mode=obj.auth_module.execution_mode,
            )

        # Create the main object
        return cls(
            id=obj.id,
            organization_id=obj.organization_id,
            slug=obj.slug,
            suite_id=obj.suite_id,
            name=obj.name,
            description=obj.description,
            business_logic_description=obj.business_logic_description,
            default_tags=obj.default_tags or [],
            auth_module_id=obj.auth_module_id,
            first_saved_at=obj.first_saved_at,
            # Get base_url from suite relationship
            base_url=BaseUrlRead.model_validate(obj.suite.base_url)
            if hasattr(obj, "suite")
            and obj.suite
            and hasattr(obj.suite, "base_url")
            and obj.suite.base_url
            else None,
            auth_module=auth_module,
            is_auth_module=obj.is_auth_module,
            is_step_module=obj.is_step_module,
            step_module_params=obj.step_module_params,
            is_setup_module=obj.is_setup_module,
            is_teardown_module=obj.is_teardown_module,
            dependencies=dependencies,
            dependents_count=obj.dependents.count()
            if hasattr(obj, "dependents") and hasattr(obj.dependents, "count")
            else 0,
            created_at=obj.created_at,
            updated_at=getattr(obj, "updated_at", None),
            file_references=file_references,
            scenario_table_enabled=obj.scenario_table_enabled,
            scenario_table_columns=obj.scenario_table_columns,
            scenario_table_data=obj.scenario_table_data,
            is_dev_branch_test=obj.is_dev_branch_test,
            expected_redirect_url=obj.expected_redirect_url,
            login_start_url=obj.login_start_url,
            execution_mode=obj.execution_mode,
        )


# ────────────────────────────────────────────────────────────────────────────
#  Suite info for test listing
# ────────────────────────────────────────────────────────────────────────────
class SuiteInfo(BaseModel):
    """Basic suite information for test listing."""

    id: int
    name: str
    description: Optional[str] = None

    class Config:
        from_attributes = True


class TestListItem(BaseModel):
    """Model for a test item in the test list view."""

    id: str
    name: str
    description: Optional[str] = None
    business_logic_description: Optional[str] = None
    createdAt: datetime = Field(..., alias="created_at")
    updatedAt: Optional[datetime] = Field(None, alias="updated_at")
    tags: List[str] = []
    status: RunStatusEnum = RunStatusEnum.NOT_RUN
    lastRunId: Optional[str] = Field(None, alias="last_run_id")
    lastRunAt: Optional[datetime] = Field(None, alias="last_run_at")
    duration: Optional[str] = None
    successRate: Optional[str] = None
    createdBy: Optional[str] = Field(None, alias="created_by")
    slug: Optional[str] = None
    runCount: int = 0  # Total number of times this test has been run
    base_url: Optional[BaseUrlRead] = None  # Will come from suite.base_url
    files: List[FileRead] = Field(
        default_factory=list, description="Files associated with this test"
    )
    suite: Optional[SuiteInfo] = Field(
        None, description="The suite this test belongs to"
    )
    is_auth_module: bool = False
    is_step_module: bool = False
    is_setup_module: bool = False
    is_teardown_module: bool = False
    dependency_ids: List[int] = Field(default_factory=list)

    # Development branch test fields
    is_dev_branch_test: bool = False
    expected_redirect_url: Optional[str] = None
    login_start_url: Optional[str] = None

    # Configuration status fields
    first_saved_at: Optional[datetime] = Field(
        None, description="When test was first saved with steps"
    )
    has_draft: bool = Field(False, description="Whether test has unsaved draft steps")

    # Scenario table fields
    scenario_table_enabled: bool = False
    scenario_count: int = Field(0, description="Number of scenarios defined")

    # Execution mode
    execution_mode: ExecutionMode = ExecutionMode.STEPS

    class Config:
        from_attributes = True
        allow_population_by_field_name = True


class StepDraft(BaseModel):
    """Model for a step draft stored in Redis."""

    type: StepType
    payload: Dict[str, Any]
    timestamp: datetime = Field(default_factory=datetime.now)

    # Ensure title is always present in payload
    @validator("payload")
    def ensure_title(cls, v: Any, values: Dict[str, Any]) -> Dict[str, Any]:
        # Ensure title exists
        if "title" not in v:
            v["title"] = ""

        if "creationMode" not in v:
            v["creationMode"] = "direct"
        # Ensure we return a dict
        return dict(v) if not isinstance(v, dict) else v


class AILocatorRequest(BaseModel):
    """Request model for the AI locator endpoint."""

    html: str
    screenshot: Optional[str] = None  # Base64 encoded image
    hint: Optional[
        Dict[str, Any]
    ] = None  # { "kind": "click", "x": 123, "y": 456 } or free text


class AILocatorResponse(BaseModel):
    """Response model for the AI locator endpoint."""

    elementDescriptor: str
    confidence: Optional[float] = None
    alternatives: Optional[List[str]] = None


class PlaywrightCmd(BaseModel):
    """Model for Playwright commands."""

    command: Literal["click", "type", "goto", "fill", "assert"]
    locator: str
    options: Dict[str, Any] = Field(default_factory=dict)


class CacheInfo(BaseModel):
    """Model for element cache information."""

    selector: str
    generatedSelectors: List[str] = Field(default_factory=list)
    role: Optional[str] = None
    name: Optional[str] = None
    attributes: Dict[str, str] = Field(default_factory=dict)
    boundingBox: Optional[List[int]] = None  # [x, y, w, h]


class StepPayloadV1(BaseModel):
    """Model for step payload with schema versioning."""

    schema_version: Literal["1.0.0"] = Field("1.0.0", alias="schema")
    id: str
    type: StepType
    description: str
    target: Optional[Dict[str, Any]] = None
    cache: Optional[CacheInfo] = None
    playwright: PlaywrightCmd


class TestResponse(BaseModel):
    id: int
    slug: str
    name: str
    description: Optional[str] = None
    business_logic_description: Optional[str] = None
    first_saved_at: Optional[datetime] = None
    default_tags: List[str] = Field(default_factory=list)
    suite_id: int
    base_url: Optional[BaseUrlRead] = None
    auth_module_id: Optional[int] = None
    created_at: datetime
    runCount: Optional[int] = None
    files: List[FileRead] = Field(
        default_factory=list, description="Files associated with this test"
    )
    is_dev_branch_test: bool = False
    execution_mode: ExecutionMode = ExecutionMode.STEPS


class TestVersionResponse(BaseModel):
    id: str
    branch: str
    version_int: int
    created_at: datetime


class StepResponse(BaseModel):
    type: str
    payload: Dict[str, Any]
    order: int


class AuthModuleMetadata(BaseModel):
    """Metadata about an auth module."""

    id: int
    name: str
    expected_redirect_url: Optional[str]
    login_start_url: Optional[str]


class AuthStepsResponse(BaseModel):
    """Response containing auth module steps and metadata."""

    steps: List[StepResponse]
    auth_module: Optional[AuthModuleMetadata]


class TestDetailResponse(BaseModel):
    test: Optional[TestResponse] = None
    latest_version: Optional[TestVersionResponse] = None
    yaml: Optional[str] = None
    has_draft: bool = False
    steps: List[StepResponse] = Field(default_factory=list)
    is_auth_module: bool = False
    is_setup_module: bool = False
    is_teardown_module: bool = False
    dependency_ids: List[int] = Field(default_factory=list)

    class Config:
        schema_extra = {
            "example": {
                "test": {
                    "id": "123",
                    "slug": "login-test",
                    "name": "Login Test",
                    "description": "Test login functionality",
                    "default_tags": ["login", "authentication"],
                    "base_url": "https://example.com",
                    "created_at": "2023-01-01T00:00:00Z",
                    "runCount": 5,
                    "files": [],
                },
                "latest_version": {
                    "id": "456",
                    "branch": "main",
                    "version_int": 1,
                    "created_at": "2023-01-01T00:00:00Z",
                },
                "yaml": "schemaVersion: 1.0.0\nname: Login Test\nslug: login-test\ntags:\n  - login\n  - authentication\nbranch: main\nsteps:\n  - type: NAVIGATE\n    payload:\n      url: https://example.com/login",
                "has_draft": False,
                "steps": [
                    {
                        "type": "NAVIGATE",
                        "payload": {"url": "https://example.com/login"},
                        "order": 0,
                    }
                ],
            }
        }


class TestsByBaseUrlItem(BaseModel):
    """Model for tests grouped under a base URL."""

    base_url: BaseUrlRead
    tests: List[TestListItem]

    class Config:
        from_attributes = True


class TestsByBaseUrlResponse(BaseModel):
    """Model for tests grouped by base URL."""

    no_base_url: List[TestListItem] = Field(
        default_factory=list, description="Tests without a base URL"
    )
    by_base_url: Dict[str, TestsByBaseUrlItem] = Field(
        default_factory=dict, description="Tests grouped by base URL"
    )

    class Config:
        from_attributes = True


class BaseUrlTestStats(BaseModel):
    """Statistics for tests under a base URL."""

    base_url: BaseUrlRead
    test_count: int

    class Config:
        from_attributes = True


class TestStatsByBaseUrlResponse(BaseModel):
    """Test count statistics grouped by base URL."""

    base_url_stats: List[BaseUrlTestStats] = Field(
        default_factory=list, description="Test counts for each base URL"
    )
    no_base_url_count: int = Field(0, description="Count of tests without a base URL")
    total_tests: int = Field(
        0, description="Total number of tests across all base URLs"
    )

    class Config:
        from_attributes = True


class CompileStepRequest(BaseModel):
    """Request schema for compiling an AI step."""

    run_id: Optional[str] = Field(None, description="Run ID to extract substeps from")
    substeps: Optional[List[Dict[str, Any]]] = Field(
        None, description="Direct substeps if available"
    )
    metadata: Optional[Dict[str, Any]] = Field(
        default_factory=lambda: {},
        description="Compilation metadata (cost, duration, etc.)",
    )


class CompileStepResponse(BaseModel):
    """Response schema for step compilation."""

    success: bool
    step_id: int
    compiled_count: int
    message: str
    metadata: Dict[str, Any]
