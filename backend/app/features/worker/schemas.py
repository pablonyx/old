"""Worker schemas."""

from enum import Enum
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, Field

from backend.app.core.schemas import StepType


class StartWorkerRequest(BaseModel):
    """Request model for starting a worker."""

    startUrl: Optional[str] = None
    testSlug: Optional[str] = Field(None, description="Test slug for file provisioning")
    orgId: Optional[int] = Field(
        None, description="Organization ID for file provisioning"
    )


class WorkerMetadata(BaseModel):
    """Metadata for a running worker."""

    sessionId: str
    devToolsUrl: str
    container_id: Optional[str] = None
    task_arn: Optional[str] = None


class WorkerStatusResponse(BaseModel):
    """Response model for worker status operations."""

    status: str


class WebsocketMessage(BaseModel):
    """Model for websocket messages."""

    type: str
    payload: Dict[str, Any]


class TargetType(str, Enum):
    """Target types for element interactions."""

    DESCRIPTION = "description"
    COORDINATES = "coordinates"


class FieldSchema(BaseModel):
    """Configuration for a single step field, as emitted by meta.yaml."""

    name: str
    kind: str
    enum: Optional[List[str]] = None
    default: Optional[Any] = None
    optional: bool = False
    ui: Optional[str] = None


class SchemaDefinition(BaseModel):
    """Full JSON Schema for steps (generated to shared/steps/schema.yaml)."""

    schema_field: Optional[str] = Field(None, alias="$schema")
    title: Optional[str] = None
    description: Optional[str] = None
    type: Optional[str] = None
    properties: Optional[Dict[str, Any]] = None
    oneOf: List[Dict[str, Any]]  # each branch for CLICK, TYPE, etc.
    allOf: Optional[List[Dict[str, Any]]] = None
    defs: Optional[Dict[str, Any]] = Field(None, alias="$defs")

    class Config:
        allow_population_by_field_name = True


class StepMetadataItem(BaseModel):
    """Metadata for a single step type, driven by shared/meta.yaml."""

    id: str  # the UI-side ID, e.g. "click"
    type: StepType  # the DSL verb, e.g. CLICK
    title: str  # human-readable name
    description: str  # help text
    category: str  # grouping for the UI
    icon: Optional[str] = None  # lucide icon key
    documentation: Optional[str] = None  # docs URL or markdown
    fields: List[FieldSchema] = []  # form fields, required or optional
    compile: Optional[List[Dict[str, Any]]] = None
    examples: Optional[List[Dict[str, Any]]] = None


class StepsMetaSchema(BaseModel):
    """Response model for step metadata and schema."""

    meta: Optional[List[StepMetadataItem]] = Field(
        None, description="Metadata for available step types"
    )
    schema_definition: Optional[SchemaDefinition] = Field(
        None, description="JSON Schema for step validation", alias="schema"
    )


# Warm pool models
class WarmPoolStatus(BaseModel):
    """Status of the warm pool of Fargate runners."""

    total: int  # tasks tracked by the pool (idle + in-use)
    idle: int  # ready to be leased
    in_use: int  # currently driving a user session


class WarmPoolScaleRequest(BaseModel):
    """Request to scale the warm pool to a specific size."""

    size: int = Field(..., ge=0, description="Desired idle pool size")


class WarmPoolScaleResponse(BaseModel):
    """Response after scaling the warm pool."""

    before: WarmPoolStatus
    after: WarmPoolStatus


# Response models for endpoints that were returning Dict[str, Any]


class PoolDebugResponse(BaseModel):
    """Response for pool debug endpoint."""

    status: WarmPoolStatus
    desired_idle: int
    idle_tasks: List[Dict[str, Any]]
    in_use_tasks: List[Dict[str, Any]]
    active_sessions: List[Dict[str, Any]]
    duplicate_containers: Dict[str, int]
    summary: Dict[str, Any]


class PoolCleanupResponse(BaseModel):
    """Response for pool cleanup endpoints."""

    recycled_count: Optional[int] = None
    disconnected_cleaned: Optional[int] = None
    orphaned_recycled: Optional[int] = None
    over_provisioned_cleaned: Optional[int] = None
    total_cleaned: Optional[int] = None
    total_recycled: Optional[int] = None
    before: WarmPoolStatus
    after: WarmPoolStatus
    desired_idle: Optional[int] = None
    stopped_count: Optional[int] = None
    message: Optional[str] = None
    cleaned: Optional[Dict[str, int]] = None


class SessionFilesResponse(BaseModel):
    """Response for checking session files."""

    status: str
    session_id: str
    message: Optional[str] = None
    count: Optional[int] = None
    files: Optional[List[Dict[str, Any]]] = None


class ConnectionStatusResponse(BaseModel):
    """Response for connection status check."""

    session_id: str
    has_agent: bool
    agent_process: Optional[str] = None
    is_local: bool
    has_heartbeat: bool
    session_exists: bool
    step_connections: int
    current_process: Dict[str, Any]


class UpdateTaskDefinitionResponse(BaseModel):
    """Response for updating task definition."""

    status: str
    active_task_def: str
    message: str


class EmergencyCleanupResponse(BaseModel):
    """Response for emergency ECS cleanup."""

    status: str
    stopped_pool_tasks: int
    stopped_zombie_tasks: int
    sync_result: Dict[str, Any]
    initiated_by: str
    timestamp: str


class CapacityStatusResponse(BaseModel):
    """Response for capacity status check."""

    vcpu: Dict[str, Any]
    pool: WarmPoolStatus
    recent_alerts: List[Dict[str, Any]]
    thresholds: Dict[str, int]


class CapacityHistoryResponse(BaseModel):
    """Response for capacity history."""

    hours: int
    metrics: List[Dict[str, Any]]


class AvailableProxiesResponse(BaseModel):
    """Response for available proxies."""

    organization: str
    proxies: List[Dict[str, Any]]
    count: int


class AssignProxySessionResponse(BaseModel):
    """Response for assigning proxy session."""

    sessionId: str
    proxyId: str
    status: str
