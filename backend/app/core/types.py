"""Common type definitions to replace dict[str, Any] usage."""

from typing import Any, Dict, List, Optional

from typing_extensions import TypedDict


class CommandResult(TypedDict, total=False):
    """Result from runner command execution."""

    success: bool
    status: str
    error: Optional[str]
    data: Dict[str, Any]
    store: Dict[str, Any]
    screenshot: Optional[str]
    cmd: Dict[str, Any]
    id: str
    verb: str
    event: str


class StepPayload(TypedDict, total=False):
    """Payload for a test step."""

    type: str
    targetDescription: Optional[str]
    value: Optional[str]
    url: Optional[str]
    assertion: Optional[str]
    description: Optional[str]
    title: Optional[str]
    selector: Optional[str]
    waitForSelector: Optional[bool]
    timeout: Optional[int]


class RunnerEvent(TypedDict, total=False):
    """Event from runner WebSocket."""

    event: str
    type: str
    data: Dict[str, Any]
    status: Optional[str]
    error: Optional[str]
    id: Optional[str]
    verb: Optional[str]
    store: Optional[Dict[str, Any]]


class AgentProgress(TypedDict):
    """Progress update from AI agent."""

    agent_name: str
    progress: int
    status: str
    message: Optional[str]
    bugs_found: int


class PageInfo(TypedDict):
    """Information about a web page."""

    url: str
    title: str
    viewport: Dict[str, int]
    domSnapshot: Optional[str]


class BugReportData(TypedDict):
    """Data for a bug report."""

    title: str
    description: str
    severity: str
    url: str
    steps_to_reproduce: List[str]
    expected_behavior: str
    actual_behavior: str
    screenshot: Optional[str]


class SwarmJobMetadata(TypedDict, total=False):
    """Metadata for swarm job updates."""

    phase: str
    progress: int
    agents_active: int
    bugs_found: int
    pages_discovered: int


class TestExecutionResult(TypedDict, total=False):
    """Result from test execution."""

    status: str
    run_id: str
    steps_executed: int
    error: Optional[str]
    error_detail: Optional[str]
    duration: Optional[float]
    artifacts: Optional[Dict[str, str]]
