"""
Pydantic schemas for organizational scenario tables.
"""
from datetime import datetime
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, ConfigDict, Field


class ScenarioColumn(BaseModel):
    """Column definition for scenario tables."""

    name: str = Field(..., description="Column name (variable name)")
    type: str = Field(default="string", description="Column data type")
    description: Optional[str] = Field(None, description="Column description")
    required: bool = Field(default=True, description="Whether this column is required")
    default_value: Optional[Any] = Field(
        None, description="Default value for the column"
    )


class ScenarioRow(BaseModel):
    """A single scenario row with its data."""

    id: str = Field(..., description="Unique scenario ID")
    enabled: bool = Field(default=True, description="Whether this scenario is enabled")
    name: str = Field(..., description="Scenario name")
    data: Dict[str, Any] = Field(
        default_factory=dict, description="Column name to value mapping"
    )


class ScenarioTableBase(BaseModel):
    """Base schema for scenario tables."""

    name: str = Field(
        ..., min_length=1, max_length=255, description="Scenario table name"
    )
    description: Optional[str] = Field(None, description="Table description")
    columns: List[ScenarioColumn] = Field(
        default_factory=list, description="Column definitions"
    )
    scenarios: List[ScenarioRow] = Field(
        default_factory=list, description="Scenario rows"
    )


class ScenarioTableCreate(ScenarioTableBase):
    """Schema for creating a scenario table."""

    pass


class ScenarioTableUpdate(BaseModel):
    """Schema for updating a scenario table."""

    name: Optional[str] = Field(None, min_length=1, max_length=255)
    description: Optional[str] = None
    columns: Optional[List[ScenarioColumn]] = None
    scenarios: Optional[List[ScenarioRow]] = None


class GenerationMetadata(BaseModel):
    """Metadata about AI-generated data."""

    last_generated_at: str  # ISO format datetime string
    generated_rows: List[int] = Field(
        default_factory=list, description="Indices of AI-generated rows"
    )
    column_prompts: Dict[str, str] = Field(
        default_factory=dict, description="Prompts used for each column"
    )
    generation_job_id: Optional[str] = None


class ScenarioTableRead(ScenarioTableBase):
    """Schema for reading a scenario table."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    organization_id: int
    created_at: datetime
    updated_at: Optional[datetime] = None
    created_by: Optional[int] = None
    linked_test_count: int = Field(
        default=0, description="Number of tests using this table"
    )
    generation_metadata: Optional[GenerationMetadata] = None


class ScenarioTableListItem(BaseModel):
    """Minimal schema for listing scenario tables."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    description: Optional[str] = None
    created_at: datetime
    scenario_count: int = Field(
        default=0, description="Number of scenarios in the table"
    )
    linked_test_count: int = Field(
        default=0, description="Number of tests using this table"
    )


class ScenarioTableWithColumns(ScenarioTableListItem):
    """Schema for scenario table with column definitions but without scenario data."""

    columns: List[ScenarioColumn] = Field(
        default_factory=list, description="Column definitions"
    )


class TestScenarioTableLink(BaseModel):
    """Schema for linking tests to scenario tables."""

    scenario_table_id: int
    enabled: bool = True


class TestScenarioTableLinkRead(TestScenarioTableLink):
    """Schema for reading test-scenario table links."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    test_id: int
    scenario_table: ScenarioTableWithColumns


class CsvImportOptions(BaseModel):
    """Options for CSV import."""

    replace_existing: bool = Field(False, description="Replace all existing scenarios")
    skip_header: bool = Field(True, description="Skip first row as header")
    column_mapping: Optional[Dict[str, str]] = Field(
        None, description="Map CSV columns to table columns"
    )


class CsvImportResult(BaseModel):
    """Result of CSV import operation."""

    success: bool
    imported_count: int
    failed_count: int
    total_rows: int
    errors: List[Dict[str, Any]] = Field(default_factory=list)
    warnings: List[str] = Field(default_factory=list)


class ColumnGenerationSpec(BaseModel):
    """Specification for generating data for a single column."""

    description: str = Field(
        ..., description="Description of the data type to generate"
    )
    examples: Optional[List[str]] = Field(
        None, description="Optional examples to guide generation"
    )


class GenerateDataRequest(BaseModel):
    """Request for AI data generation."""

    row_count: int = Field(..., ge=1, le=1000, description="Number of rows to generate")
    column_specs: Dict[str, ColumnGenerationSpec] = Field(
        ..., description="Generation specifications for each column"
    )
    mode: str = Field(
        default="replace",
        description="Generation mode: replace, append, or preview",
        pattern="^(replace|append|preview)$",
    )
    selected_rows: Optional[List[int]] = Field(
        None, description="Specific row indices to regenerate (for partial updates)"
    )


class GenerateDataResponse(BaseModel):
    """Response for AI data generation request."""

    job_id: str = Field(..., description="Unique job identifier")
    status: str = Field(
        ..., description="Job status: pending, processing, completed, failed"
    )
    estimated_time_seconds: Optional[int] = Field(
        None, description="Estimated completion time"
    )
    message: Optional[str] = Field(None, description="Status message")


class GenerationProgress(BaseModel):
    """Progress update for data generation."""

    job_id: str
    current_row: int
    total_rows: int
    current_column: Optional[str] = None
    percentage: float = Field(ge=0.0, le=100.0)
    status: str
    generated_data: Optional[List[ScenarioRow]] = Field(
        None, description="Partial results for preview mode"
    )
    error: Optional[str] = None
