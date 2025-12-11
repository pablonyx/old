from datetime import datetime
from typing import Any, Dict, List, Literal, Optional, Union

from pydantic import BaseModel, Field


class Hint(BaseModel):
    """Model for element location hints."""

    kind: Literal["click", "description", "select", "hybrid"]  # Added hybrid type
    x: Optional[float] = None
    y: Optional[float] = None
    text: Optional[str] = None


class PageContext(BaseModel):
    """Page context for element location."""

    url: str
    title: Optional[str] = None
    timestamp: str  # ISO format


class ActionContext(BaseModel):
    """Context about the intended action to help with element selection."""

    stepType: Literal[
        "CLICK",
        "TYPE",
        "SELECT",
        "FILE_UPLOAD",
        "SCROLL",
        "HOVER",
        "ELEMENT_CHECK",
        "COPY",
        "FLEXIBLE_SELECT",
        "GET_PAGE_TEXT",
    ]
    expectedElementType: Optional[str] = None  # e.g., "button", "input", "select"


class LocateRequest(BaseModel):
    """Model for locate request."""

    html: str
    viewport: Optional[Dict[str, int]] = None
    hint: Hint
    screenshot: Optional[str] = None  # Base64 encoded image for AI analysis
    actionContext: Optional[
        ActionContext
    ] = None  # NEW: Context for better element selection
    page_context: Optional[PageContext] = None  # NEW: Page context for hybrid location


class LocateResponse(BaseModel):
    """Model for locate response."""

    elementDescriptor: str
    primarySelector: Optional[str] = None
    generatedSelectors: Optional[List[str]] = None
    role: Optional[str] = None
    name: Optional[str] = None
    attributes: Dict[str, Any] = {}
    boundingBox: Optional[List[int]] = None
    confidence: Optional[float] = None
    naturalLanguageDescription: Optional[
        str
    ] = None  # NEW: Human-readable description of the element


class AssertRequest(BaseModel):
    """Model for assertion request."""

    html: str
    assertion: str
    screenshot: Optional[str] = None  # Base64 encoded image for visual assertions
    viewport: Optional[Dict[str, int]] = None
    highlightSelector: Optional[
        str
    ] = None  # Optional selector to highlight before screenshot


class AssertResponse(BaseModel):
    """Model for assertion response."""

    passed: bool
    reasoningPath: str


class ExtractRequest(BaseModel):
    """Model for AI extraction request."""

    html: str
    prompt: str
    screenshot: Optional[str] = None  # Base64 encoded image for visual extraction
    url: Optional[str] = None  # Page URL for context


class ExtractResponse(BaseModel):
    """Model for AI extraction response."""

    extractedValue: Any  # The extracted value (can be string, number, list, dict, etc.)
    confidence: float
    reasoning: str
    valueType: str  # Type of the extracted value (string, number, array, object, etc.)


class AIAssertionRequest(BaseModel):
    """Model for AI assertion requests."""

    assertion: str
    contextData: Dict[str, Any] = {}


class AIAssertionResponse(BaseModel):
    """Model for AI assertion responses."""

    result: bool
    confidence: float
    explanation: str
    details: Optional[Dict[str, Any]] = None


class NaturalLanguageCompileRequest(BaseModel):
    """Request to compile a natural language description into a specific step."""

    description: str
    html: str
    url: str
    testId: Optional[str] = None
    viewport: Optional[Dict[str, int]] = None
    existingSteps: Optional[List[Dict[str, Any]]] = None


class CompiledStepSuggestion(BaseModel):
    """A suggested compilation of natural language to a specific step."""

    stepType: str  # e.g., "CLICK", "TYPE", etc.
    payload: Dict[str, Any]
    confidence: float
    reasoning: str
    selector: Optional[str] = None


class NaturalLanguageCompileResponse(BaseModel):
    """Response from natural language compilation."""

    suggestion: CompiledStepSuggestion
    alternatives: List[CompiledStepSuggestion] = []
    cached: bool = False
    cacheKey: Optional[str] = None
    error: Optional[str] = None
    suggestion_text: Optional[str] = None


class CompilationApprovalRequest(BaseModel):
    """Request to approve and cache a compilation."""

    title: str
    testId: str
    url: str
    approvedCompilation: CompiledStepSuggestion


class CompilationCacheEntry(BaseModel):
    """Cached compilation entry."""

    id: str
    description: str
    testId: Optional[str]
    urlPattern: str
    compiledType: str
    compiledPayload: Dict[str, Any]
    confidence: float
    usageCount: int
    createdAt: datetime
    lastUsedAt: datetime


class TestGenerationRequest(BaseModel):
    """Request to generate a test from natural language goal."""

    goal: str = Field(
        ...,
        description="Natural language description of what the test should accomplish",
    )
    starting_url: Optional[str] = Field(None, description="URL to start the test from")


class TestGenerationResponse(BaseModel):
    """Response from test generation endpoint."""

    job_id: str = Field(..., description="Unique job ID to track the generation")
    status: str = Field(..., description="Current status of the generation job")
    message: Optional[str] = Field(None, description="Status message or error details")


class HealRequest(BaseModel):
    """Request to heal a failing test step."""

    run_id: int = Field(..., description="The run ID for audit trail")
    step_id: str = Field(..., description="The step ID (payload.id) to heal")
    html: str = Field(..., description="Current page HTML content")
    screenshot: Optional[str] = Field(None, description="Base64 encoded screenshot")
    step_type: str = Field(..., description="Type of step (CLICK, TYPE, etc)")
    original_selector: str = Field(..., description="The selector that failed")
    error: str = Field(..., description="The error message from failure")


class HealResponse(BaseModel):
    """Response from healing attempt."""

    selector: str = Field(..., description="New healed selector")
    confidence: float = Field(
        ..., ge=0.0, le=1.0, description="Confidence in the healing"
    )
    reason: str = Field(..., description="Explanation of the healing")
    trace_id: Optional[str] = Field(None, description="Trace ID for debugging")


# Response models for endpoints that were returning Dict[str, Any]


class CompilationApprovalResponse(BaseModel):
    """Response from compilation approval."""

    status: str
    cacheKey: Optional[str] = None
    message: str
    error: Optional[str] = None


class CompilationCacheInvalidateResponse(BaseModel):
    """Response from cache invalidation."""

    status: str
    message: str


class CompilationCacheCheckResponse(BaseModel):
    """Response from compilation cache check."""

    cached: bool
    result: Optional[NaturalLanguageCompileResponse] = None


class GenerateStepTitleResponse(BaseModel):
    """Response from step title generation."""

    title: str
    confidence: str


class GenerateTestDescriptionResponse(BaseModel):
    """Response from test description generation."""

    description: str
    confidence: str


class TestGenerationStartResponse(BaseModel):
    """Response from starting test generation."""

    job_id: str
    task_id: str
    status: str
    message: str
    websocket_url: str


class TestGenerationStatusResponse(BaseModel):
    """Response from test generation status check."""

    job_id: str
    status: str
    goal: str
    base_url: Optional[str] = None
    test_yaml: Optional[str] = None
    test_json: Optional[Dict[str, Any]] = None
    error_message: Optional[str] = None
    started_at: Optional[str] = None
    completed_at: Optional[str] = None
    clarifications_count: int
    exploration_history: Optional[List[Dict[str, Any]]] = None
    rrweb_url: Optional[str] = None
    rrweb_event_count: Optional[int] = None
    duration_ms: Optional[int] = None
    clarifications: Optional[List[Dict[str, Any]]] = None


class DraftTestListItem(BaseModel):
    """Item in draft test list."""

    id: int
    job_id: str
    goal: str
    base_url: Optional[str] = None
    status: str
    suite_id: Optional[int] = None
    created_at: str
    started_at: Optional[str] = None
    completed_at: Optional[str] = None
    has_clarifications: bool
    clarification_question: Optional[str] = None
    error_message: Optional[str] = None
    test_json: Optional[Dict[str, Any]] = None
    test_yaml: Optional[str] = None
    exploration_history: Optional[List[Dict[str, Any]]] = None


# Request models for endpoints using Dict[str, Any]


class CompilationCacheInvalidateRequest(BaseModel):
    """Request to invalidate compilation cache."""

    description: str
    url: str
    testId: Optional[str] = None


class CompilationCacheCheckRequest(BaseModel):
    """Request to check compilation cache."""

    description: str
    url: str
    testId: Optional[str] = None


class GenerateTestDescriptionRequest(BaseModel):
    """Request to generate test description."""

    test_name: Optional[str] = None
    steps: List[Dict[str, Any]]


class TestGenerationStartRequest(BaseModel):
    """Request to start test generation."""

    goal: str
    suite_id: Optional[int] = None
    start_from_logged_in_state: bool = False
    auth_module_id: Optional[int] = None
    base_url: Optional[str] = None


class ClarificationAnswerRequest(BaseModel):
    """Request to answer clarification."""

    answer: str


class ChooseElementRequest(BaseModel):
    """Request to choose element from candidates."""

    candidates: List[Dict[str, Any]]
    description: str


class ExecuteObjectiveRequest(BaseModel):
    """Request to execute objective."""

    objective: str
    session_id: str
    current_url: str
    dom_snapshot: Union[str, Dict[str, Any]] = ""
    screenshot_base64: Optional[str] = None
    page_text: str = ""
    include_visual_context: bool = True
    max_attempts: int = 5
    timeout: int = 30000
    cost_limit: float = 0.1
    lock_success_path: bool = False
    mode: str = "ai_nl_execution"  # "ai" for single-shot, "ai_nl_execution" for exploration-first (default)
    verifyOnce: bool = (
        False  # Deprecated - use mode instead (default False for exploration mode)
    )
    step_id: Optional[str] = None  # ID of the step for substep association


class ExecuteStepRequest(BaseModel):
    """Request to execute step."""

    step: Dict[str, Any]
    session_id: str


class ConvertAIStepRequest(BaseModel):
    """Request to convert AI step."""

    step: Dict[str, Any]


class ClarificationAnswerResponse(BaseModel):
    """Response from submitting clarification answer."""

    status: str
    message: str


class PromoteDraftTestResponse(BaseModel):
    """Response from promoting draft test."""

    status: str
    test_id: int
    slug: str
    message: str


class DeleteDraftTestResponse(BaseModel):
    """Response from deleting draft test."""

    status: str
    message: str


class DraftRecordingResponse(BaseModel):
    """Response from getting draft recording."""

    url: str
    event_count: Optional[int] = None
    duration_ms: Optional[int] = None


class LiveEventsResponse(BaseModel):
    """Response from getting live events."""

    events: List[Dict[str, Any]]


class ElementChoiceResponse(BaseModel):
    """Response from AI element selection."""

    selected: Dict[str, Any]
    reasoning: str
    confidence: float


class ExecuteObjectiveResponse(BaseModel):
    """Response from executing an AI objective."""

    success: bool
    actions: List[Dict[str, Any]]
    thinking_process: List[str] = []
    substeps: List[Dict[str, Any]]
    total_cost: float
    error: Optional[str] = None


class ConvertAIStepResponse(BaseModel):
    """Response from converting AI_NL step to regular steps."""

    success: bool
    convertedSteps: List[Dict[str, Any]]
    originalStepId: str
    message: str


class TestEndpointResponse(BaseModel):
    """Response from test endpoint."""

    status: str
    message: str
