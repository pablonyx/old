"""Pydantic schemas for AI agents."""

from datetime import datetime
from enum import Enum
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, Field

# ==================== Core Agent Models ====================


class AgentMode(str, Enum):
    """Agent operation modes."""

    TEST_GENERATION = "test_generation"
    RECON = "recon"
    EDGE_CASE = "edge_case"
    STUDIO_CHAT = "studio_chat"
    NL_EXECUTION = "nl_execution"
    AI_NL_EXECUTION = "ai_nl_execution"  # For AI_NL step execution with exploration
    SYNTH = "synth"  # New mode for synthesizing flows from recon data


class StepType(str, Enum):
    """Test step types - matches the command types."""

    NAVIGATE = "NAVIGATE"
    CLICK = "CLICK"
    TYPE = "TYPE"
    ASSERT = "ASSERT"
    ASSERT_TEXT = "ASSERT_TEXT"
    ASSERT_ELEMENT = "ASSERT_ELEMENT"
    ASSERT_URL = "ASSERT_URL"
    WAIT = "WAIT"
    SCREENSHOT = "SCREENSHOT"
    BUG_REPORT = "BUG_REPORT"
    SCROLL = "SCROLL"
    SELECT = "SELECT"
    HOVER = "HOVER"
    DRAG_AND_DROP = "DRAG_AND_DROP"
    KEY_PRESS = "KEY_PRESS"
    CLEAR = "CLEAR"
    REFRESH = "REFRESH"
    GO_BACK = "GO_BACK"
    GO_FORWARD = "GO_FORWARD"
    SET_VIEWPORT = "SET_VIEWPORT"
    EXECUTE_SCRIPT = "EXECUTE_SCRIPT"
    WAIT_FOR_ELEMENT = "WAIT_FOR_ELEMENT"
    WAIT_FOR_TEXT = "WAIT_FOR_TEXT"
    UPLOAD_FILE = "UPLOAD_FILE"


# ==================== Flow Discovery Models ====================


class DiscoveredFlow(BaseModel):
    """A discovered user flow from exploration."""

    name: str = Field(..., description="Flow name e.g., 'User Login'")
    url_path: str = Field(..., description="Starting path e.g., '/login'")
    description: str = Field(..., description="Brief flow description")


# ==================== Page Catalog Models ====================


class PageInfo(BaseModel):
    """Information about a discovered page."""

    url: str
    title: str
    summary: str
    forms_count: int = 0
    inputs_count: int = 0
    buttons_count: int = 0
    links_count: int = 0

    class Config:
        extra = "allow"  # Allow additional fields from DOM snapshot


class PageCatalogEntry(BaseModel):
    """Entry in the page catalog."""

    url: str
    title: str
    summary: str
    discovered_at: datetime = Field(default_factory=datetime.utcnow)

    @classmethod
    def from_page_info(cls, page_info: PageInfo) -> "PageCatalogEntry":
        """Create catalog entry from page info."""
        return cls(url=page_info.url, title=page_info.title, summary=page_info.summary)


# ==================== Test Step Models ====================


class TestStepPayload(BaseModel):
    """Base payload for test steps."""

    title: Optional[str] = None
    creationMode: str = "direct"

    class Config:
        extra = "allow"


class TestStep(BaseModel):
    """A single test step."""

    type: StepType
    payload: Dict[str, Any]  # Keep as dict for flexibility
    order: Optional[int] = None


class BugReport(BaseModel):
    """Bug report from edge case testing."""

    type: str = Field(default="BUG_REPORT")
    title: str
    description: str
    severity: str
    reproductionSteps: List[str]
    url: Optional[str] = None
    screenshot: Optional[str] = None
    errorMessage: Optional[str] = None


# ==================== Agent Metadata Models ====================


class AgentMetadata(BaseModel):
    """Metadata about the agent run."""

    generated_by: str = "test_generator_agent"
    job_id: str
    trace_id: str
    iterations: int
    test_steps_count: int
    bug_reports_count: int = 0
    exploration_actions_count: int
    clarifications_used: int
    mode: str
    timestamp: str  # ISO string
    page_catalog: Optional[List[Dict[str, Any]]] = None

    class Config:
        use_enum_values = True


# ==================== Test Definition Models ====================


class GeneratedTest(BaseModel):
    """The generated test definition."""

    name: str
    description: str
    steps: List[Dict[str, Any]]  # List of step dictionaries
    metadata: AgentMetadata


# ==================== Exploration History Models ====================


class ExplorationAction(BaseModel):
    """Record of an exploration action."""

    tool: str
    input: Dict[str, Any]
    result: Dict[str, Any]
    timestamp: str  # ISO string


# ==================== Agent Result Models ====================


class AgentResultSummary(BaseModel):
    """Summary statistics of the agent run."""

    total_iterations: int
    final_test_steps: int
    bug_reports: int
    exploration_actions: int
    clarifications_needed: int


class AgentResult(BaseModel):
    """Complete result from TestGeneratorAgent.run()."""

    success: bool
    test: Optional[GeneratedTest] = None
    error: Optional[str] = None
    steps_generated: int = 0
    iteration_history: List[Dict[str, Any]] = Field(default_factory=list)
    exploration_history: List[Dict[str, Any]] = Field(default_factory=list)
    clarifications: List[Dict[str, Any]] = Field(default_factory=list)
    summary: Optional[AgentResultSummary] = None
    discovered_flows: Optional[
        List[DiscoveredFlow]
    ] = None  # New field for RECON/SYNTH modes

    @property
    def page_catalog(self) -> Optional[List[Dict[str, Any]]]:
        """Convenience accessor for page catalog."""
        if self.test and self.test.metadata:
            return self.test.metadata.page_catalog
        return None

    def get_bug_reports(self) -> List[Dict[str, Any]]:
        """Extract all bug reports from the test steps."""
        if not self.test:
            return []
        bug_reports = []
        for step in self.test.steps:
            if isinstance(step, dict) and step.get("type") == "BUG_REPORT":
                bug_reports.append(step)
        return bug_reports
