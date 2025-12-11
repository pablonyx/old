"""Type definitions for AI features."""

from typing import Any, Dict, List, Literal, Optional

from typing_extensions import TypedDict


class HealingResult(TypedDict):
    """Result from AI-powered step healing."""

    selector: str
    confidence: float
    reason: str
    fallback_selectors: Optional[List[str]]


class AssertionResult(TypedDict):
    """Result from AI assertion validation."""

    passed: bool
    message: str
    expected: str
    actual: str
    confidence: float


class ElementDescription(TypedDict):
    """Description of a UI element found by AI."""

    selector: str
    text: str
    type: str
    attributes: Dict[str, str]
    confidence: float


class ActionContext(TypedDict):
    """Context for element location actions."""

    stepType: str
    previousSteps: Optional[List[Dict[str, Any]]]
    testGoal: Optional[str]


class ElementBoundingBox(TypedDict):
    """Bounding box of an element."""

    x: float
    y: float
    width: float
    height: float


class ElementMetadata(TypedDict):
    """Rich metadata about an element."""

    tag: str
    text: str
    role: Optional[str]
    name: Optional[str]
    type: Optional[str]
    placeholder: Optional[str]
    value: Optional[str]
    ariaLabel: Optional[str]
    ariaDescribedBy: Optional[str]
    title: Optional[str]
    href: Optional[str]
    src: Optional[str]
    alt: Optional[str]
    classList: List[str]
    id: Optional[str]
    dataTestId: Optional[str]
    isVisible: bool
    isEnabled: bool
    isChecked: Optional[bool]
    isSelected: Optional[bool]
    hasNestedInteractiveElements: bool
    childrenCount: int
    boundingBox: Optional[ElementBoundingBox]
    computedStyles: Optional[Dict[str, str]]
    attributes: Dict[str, str]


class LocateHint(TypedDict):
    """Hint for locating elements."""

    kind: Literal["click", "description", "selector", "hybrid"]
    x: Optional[float]
    y: Optional[float]
    text: Optional[str]
    selector: Optional[str]


class LocateRequestData(TypedDict):
    """Request data for element location."""

    hint: LocateHint
    html: str
    actionContext: ActionContext
    screenshot: Optional[str]
    pageContext: Optional[Dict[str, Any]]


class LocateResponseData(TypedDict):
    """Response data for element location."""

    selector: str
    confidence: float
    reasoning: str
    naturalDescription: str
    metadata: ElementMetadata
    alternativeSelectors: List[str]
    boundingBox: Optional[ElementBoundingBox]


class AssertRequestData(TypedDict):
    """Request data for AI assertions."""

    assertion: str
    html: str
    screenshot: Optional[str]
    pageContext: Optional[Dict[str, Any]]


class AssertResponseData(TypedDict):
    """Response data for AI assertions."""

    result: bool
    reasoning: str
    confidence: float
    evidence: List[str]
    suggestion: Optional[str]


class ExtractRequestData(TypedDict):
    """Request data for content extraction."""

    instruction: str
    html: str
    screenshot: Optional[str]
    schema: Optional[Dict[str, Any]]


class ExtractResponseData(TypedDict):
    """Response data for content extraction."""

    data: Dict[str, Any]
    confidence: float
    reasoning: str


class HealRequestData(TypedDict):
    """Request data for step healing."""

    step: Dict[str, Any]
    error: str
    html: str
    screenshot: Optional[str]
    previousSteps: Optional[List[Dict[str, Any]]]


class HealResponseData(TypedDict):
    """Response data for step healing."""

    healed: bool
    selector: Optional[str]
    suggestion: str
    confidence: float
    alternativeSelectors: Optional[List[str]]


class CompileRequestData(TypedDict):
    """Request data for natural language compilation."""

    instruction: str
    pageContext: Dict[str, Any]
    existingSteps: Optional[List[Dict[str, Any]]]
    screenshot: Optional[str]


class CompileResponseData(TypedDict):
    """Response data for natural language compilation."""

    steps: List[Dict[str, Any]]
    reasoning: str
    confidence: float
    warnings: Optional[List[str]]


class ElementCandidateData(TypedDict):
    """Data about a candidate element."""

    selector: str
    text: str
    confidence: float
    boundingBox: Optional[ElementBoundingBox]
    metadata: ElementMetadata
    reasoning: str


class ChooseElementRequest(TypedDict):
    """Request to choose best element from candidates."""

    candidates: List[ElementCandidateData]
    description: str
    actionContext: Optional[ActionContext]


class ChooseElementResponse(TypedDict):
    """Response with chosen element."""

    selected: Optional[ElementCandidateData]
    reasoning: str
    confidence: float
