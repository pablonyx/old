"""Type definitions for AI agents module."""

from datetime import datetime
from enum import Enum
from typing import Any, Dict, List, Literal, Optional, Union

from pydantic import BaseModel, Field
from typing_extensions import TypedDict

# ==================== Agent State ====================


class AgentState(str, Enum):
    """States of the test generator agent."""

    INITIALIZING = "initializing"
    EXPLORING = "exploring"
    WAITING_FOR_CLARIFICATION = "waiting_for_clarification"
    BUILDING_TEST = "building_test"
    COMPLETE = "complete"
    FAILED = "failed"


# ==================== Browser Automation Types ====================


class BrowserCoordinates(TypedDict):
    """Coordinates for browser interactions."""

    x: float
    y: float


class ElementInfo(TypedDict):
    """Information about a DOM element."""

    selector: str
    text: str
    type: str
    tag: str
    role: Optional[str]
    ariaLabel: Optional[str]
    placeholder: Optional[str]
    value: Optional[str]
    href: Optional[str]
    isVisible: bool
    isClickable: bool
    boundingBox: Optional[Dict[str, float]]
    attributes: Dict[str, str]
    confidence: float


class DOMSnapshot(TypedDict):
    """Browser DOM snapshot data."""

    url: str
    title: str
    domSnapshot: str  # HTML content
    timestamp: str
    viewportHeight: int
    viewportWidth: int


class PageContextInfo(TypedDict):
    """Page context information from browser."""

    url: str
    title: str
    headings: List[str]
    links: List[Dict[str, str]]
    buttons: List[str]
    inputs: List[Dict[str, str]]
    forms: List[Dict[str, Any]]
    rawText: str
    elementCount: int


# ==================== Tool Input/Output Types ====================


class NavigateToolInput(TypedDict):
    """Input for navigation tool."""

    url: str


class ClickToolInput(TypedDict):
    """Input for click tool."""

    selector: str
    x: Optional[float]
    y: Optional[float]


class TypeToolInput(TypedDict):
    """Input for type tool."""

    targetDescription: str
    value: str
    pressEnter: Optional[bool]


class SelectToolInput(TypedDict):
    """Input for select tool."""

    targetDescription: str
    value: str
    selectionMethod: Optional[Literal["value", "text", "index"]]


class AssertionToolInput(TypedDict):
    """Input for assertion tool."""

    assertion: str
    selector: Optional[str]


class ScreenshotToolInput(TypedDict):
    """Input for screenshot tool."""

    fullPage: Optional[bool]


class FindElementsToolInput(TypedDict):
    """Input for find elements tool."""

    description: str


class StepExecutionResult(BaseModel):
    """Result from executing a browser step."""

    success: bool
    error: Optional[str] = None
    data: Optional[Dict[str, Any]] = None
    screenshot: Optional[str] = None
    html: Optional[str] = None


# ==================== Test Step Types ====================


class BaseTestStep(TypedDict):
    """Base structure for all test steps."""

    type: str
    title: Optional[str]


class NavigateStep(BaseTestStep):
    """Navigate test step."""

    url: str


class ClickStep(BaseTestStep):
    """Click test step."""

    targetDescription: str
    selector: Optional[str]


class TypeStep(BaseTestStep):
    """Type test step."""

    targetDescription: str
    value: str
    pressEnter: Optional[bool]


class AssertionStep(BaseTestStep):
    """AI assertion test step."""

    assertion: str


class SelectStep(BaseTestStep):
    """Select test step."""

    targetDescription: str
    value: str
    selectionMethod: Optional[Literal["value", "text", "index"]]


# Union type for all test steps
TestStep = Union[NavigateStep, ClickStep, TypeStep, AssertionStep, SelectStep]


# ==================== Agent Iteration Types ====================


class ToolUseRecord(TypedDict):
    """Record of a tool use."""

    tool: str
    input: Dict[str, Any]
    result: Dict[str, Any]
    timestamp: str


class ExplorationAction(TypedDict):
    """Record of an exploration action."""

    tool: str
    input: Dict[str, Any]
    result: Dict[str, Any]


class IterationRecord(BaseModel):
    """Record of a single agent iteration."""

    iteration_number: int
    timestamp: datetime = Field(default_factory=datetime.utcnow)
    state: AgentState
    # Tool usage
    tool_used: Optional[str] = None
    tool_input: Optional[Dict[str, Any]] = None
    tool_result: Optional[Dict[str, Any]] = None
    # Agent reasoning
    agent_reasoning: Optional[str] = None
    # Test steps added this iteration (only from test_step.* tools)
    test_steps_added: List[Dict[str, Any]] = Field(default_factory=list)
    # Exploration actions taken (from exploration.* tools)
    exploration_actions: List[Dict[str, Any]] = Field(default_factory=list)
    # Errors or issues
    error: Optional[str] = None


# ==================== AI Engine Types ====================


class AIActionArgs(TypedDict, total=False):
    """Arguments for AI actions."""

    selector: Optional[str]
    description: Optional[str]
    targetDescription: Optional[str]  # Used by TYPE, CLICK and other actions
    text: Optional[str]
    url: Optional[str]
    value: Optional[str]
    duration: Optional[int]
    condition: Optional[str]
    replaceContent: Optional[bool]  # Used by TYPE action
    disableAiRecovery: Optional[bool]  # Used by multiple actions
    caseSensitive: Optional[bool]  # Used by PAGE_CHECK
    searchVisibleOnly: Optional[bool]  # Used by PAGE_CHECK


class AIAction(TypedDict):
    """AI action to be executed."""

    verb: str
    args: AIActionArgs
    reasoning: str
    confidence: float


class AIExecutionContext(TypedDict):
    """Context provided to AI for execution."""

    url: str
    screenshot_base64: Optional[str]
    dom_snapshot: Optional[Dict[str, Any]]
    page_text: Optional[str]
    available_elements: Optional[List[ElementInfo]]


# ==================== WebSocket Message Types ====================


class ExecuteCommandMessage(TypedDict):
    """Execute command via WebSocket."""

    type: Literal["execute"]
    payload: Dict[str, Any]
    id: str


class CommandResponseMessage(TypedDict):
    """Response from command execution."""

    event: Literal["cmd_response"]
    commandId: str
    response: Dict[str, Any]


class RecordingEventMessage(TypedDict):
    """Recording event from browser."""

    event: Literal["recording_event"]
    data: Dict[str, Any]


class RunnerStatusMessage(TypedDict):
    """Runner status update."""

    event: Literal["runner_status"]
    data: Dict[str, Any]
    timestamp: str


# Union type for WebSocket messages
WebSocketMessage = Union[
    ExecuteCommandMessage,
    CommandResponseMessage,
    RecordingEventMessage,
    RunnerStatusMessage,
]


# ==================== Chat UI Message Types ====================


class ChatMessageMetadata(TypedDict, total=False):
    """Metadata for chat messages."""

    icon: Optional[str]
    duration: Optional[int]
    status: Optional[str]
    thinking: Optional[bool]


class CodeBlock(TypedDict):
    """Code block in chat message."""

    language: str
    code: str


class ExpandableDetails(TypedDict):
    """Expandable details in chat message."""

    title: str
    content: str


class TableData(TypedDict):
    """Table data in chat message."""

    headers: List[str]
    rows: List[List[str]]


class StepDetails(TypedDict):
    """Step details for test step messages."""

    type: str
    title: str
    config: Dict[str, Any]


class ChatMessage(TypedDict):
    """Chat message sent to UI."""

    job_id: str
    event: Literal["agent_message"]
    origin: Literal["agent"]
    ts: str
    data: Dict[str, Any]  # Contains type, content, metadata, etc.


# ==================== Clarification Types ====================


class ClarificationRequest(BaseModel):
    """Request for clarification from user."""

    question: str
    options: Optional[List[str]] = None
    context: Optional[str] = None


class ClarificationResponse(BaseModel):
    """User's response to clarification request."""

    answer: str
    timestamp: datetime = Field(default_factory=datetime.utcnow)


# ==================== Natural Language Execution Types ====================


class NLExecutionVerdict(TypedDict):
    """Verdict from natural language test execution."""

    success: bool
    summary: str
    error: Optional[str]


# ==================== Element Selection Types ====================


class ElementCandidate(TypedDict):
    """Candidate element for selection."""

    selector: str
    text: str
    confidence: float
    attributes: Dict[str, str]
    boundingBox: Optional[Dict[str, float]]


class ElementSelectionResult(TypedDict):
    """Result of element selection."""

    selected: ElementInfo
    candidates: List[ElementCandidate]
    reasoning: str
