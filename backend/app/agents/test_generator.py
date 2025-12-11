"""Test Generator Agent for autonomous test creation."""

import asyncio
import json
import uuid
from datetime import datetime
from enum import Enum
from typing import Any, Dict, List, Optional, Tuple

import structlog
from anthropic import AsyncAnthropic

from backend.app.agents.schemas import (
    AgentMetadata,
    AgentMode,
    AgentResult,
    AgentResultSummary,
    GeneratedTest,
)
from backend.app.agents.step_loader import get_test_step_fields, load_test_step_verbs
from backend.app.agents.types import (
    AgentState,
    ClarificationRequest,
    ClarificationResponse,
    IterationRecord,
    StepExecutionResult,
)
from backend.app.core.config import settings
from backend.app.shared import event_bus  # Import event bus for persistence

logger = structlog.get_logger(__name__)


# Load test step verbs dynamically
AVAILABLE_TEST_VERBS = load_test_step_verbs()


# ------------------------------------------------------------------
# ⬇️  NEW helper that wraps any WebSocket-like object so every
#     outgoing send_json is traced.  Attribute-access falls back
#     to the underlying object, so receive_json() etc. keep working.
# ------------------------------------------------------------------
class _DebugWSProxy:  # noqa: D101
    """Wraps a WebSocket so every outbound message is both logged *and* persisted."""

    def __init__(self, ws: Any, name: str, job_id: Optional[str] = None) -> None:
        self._ws = ws
        self._name = name
        self._job_id = job_id

    async def send_json(self, payload: Dict[str, Any]) -> None:
        logger.debug(
            "WS-OUT",
            ws=self._name,
            msg_event=payload.get("event") or payload.get("type"),
            preview=str(payload)[:250],
        )
        await self._ws.send_json(payload)
        # Persist for tab-refresh recovery
        if self._job_id:
            try:
                event_bus.publish(self._job_id, payload)
            except Exception as e:  # noqa: BLE001
                logger.warning(
                    "Failed to persist WS event", error=str(e), job_id=self._job_id
                )

    def __getattr__(self, item: str) -> Any:  # noqa: D401
        return getattr(self._ws, item)


# ------------------------------------------------------------------


class ToolName(str, Enum):
    """Internal tool identifiers used by the agent (with dot-syntax)."""

    # Exploration tools – for discovery, don't appear in final test
    # REMOVED: EXPLORE_NAVIGATE - forcing navigation through UI clicks only
    EXPLORE_CLICK = "exploration.click"
    EXPLORE_GET_PAGE_INFO = "exploration.get_page_info"
    EXPLORE_GET_PAGE_TEXT = "exploration.get_page_text"
    EXPLORE_FIND_ELEMENTS = "exploration.find_elements"
    EXPLORE_GET_CLICKABLE_ELEMENTS = "exploration.get_clickable_elements"
    EXPLORE_SCREENSHOT = "exploration.screenshot"

    # Special tools
    ASK_HUMAN = "ask_human"


# Dynamically create test step tool names
def create_test_step_tool_name(verb: str) -> str:
    """Create a test step tool name from a verb (internal dot-syntax)."""
    return f"test_step.{verb.lower()}"


# ------------------------------------------------------------
# Helper to convert a tool name to a version compliant with the
# Anthropic tools API (only alphanumerics, hyphen, underscore).
# We simply replace dots with underscores.
# ------------------------------------------------------------


def _sanitize_tool_name(name: str) -> str:
    """Return a version of `name` that complies with Anthropic's ^[a-zA-Z0-9_-]{1,64}$ regex."""
    return name.replace(".", "_")


# StepExecutionResult, ClarificationRequest, and ClarificationResponse are now imported from types.py


# AgentState is now imported from types.py


# IterationRecord is now imported from types.py


class TestGeneratorAgent:
    """Agent that explores an application and generates test scripts.

    This agent handles visual context (screenshots) by:
    1. Extracting screenshots from tool execution results
    2. Temporarily storing them with metadata during tool processing
    3. Adding them as proper image content blocks in messages to Claude
    4. Following Anthropic's image format requirements for vision capabilities

    Screenshot Flow:
    - Tool returns screenshot in result.screenshot (base64 or data URI)
    - Screenshot is extracted from JSON to avoid duplication
    - Screenshot is queued in _pending_screenshots with metadata
    - When all tools complete, screenshots are added as image blocks
    - Claude receives both tool results (as JSON) and images (as content blocks)

    This approach ensures Claude can properly "see" screenshots rather than
    receiving them as base64 strings buried in JSON tool results.
    """

    def __init__(
        self,
        job_id: str,
        goal: str,
        base_url: str,
        runner_ws: Any,  # WebSocket connection to runner
        ui_ws: Any,  # WebSocket connection to UI
        authenticated_context: Optional[Dict[str, Any]] = None,
        mode: AgentMode = AgentMode.TEST_GENERATION,
        system_prompt: Optional[str] = None,  # Optional custom system prompt
        variables: Optional[Dict[str, str]] = None,  # Available variables
    ):
        self.job_id = job_id
        self.goal = goal
        self.base_url = base_url
        self.mode = mode
        self.custom_system_prompt = system_prompt  # Store custom system prompt
        self.variables = variables or {}  # Store available variables
        # Wrap sockets so every outbound message is logged **and stored**
        self.runner_ws = _DebugWSProxy(runner_ws, "runner_ws")  # no persistence needed
        self.ui_ws = _DebugWSProxy(ui_ws, "ui_ws", job_id=job_id)  # persist UI messages
        self.authenticated_context = authenticated_context
        self.state = AgentState.INITIALIZING

        # Initialize Anthropic client (will be created lazily in run())
        self.client: Optional[AsyncAnthropic] = None

        # Agent memory
        self.final_steps: List[Dict[str, Any]] = []  # Only test_step.* actions go here
        self.exploration_history: List[Dict[str, Any]] = []  # All exploration.* actions
        self.iteration_history: List[
            IterationRecord
        ] = []  # Complete iteration tracking
        self.clarifications: List[
            Tuple[ClarificationRequest, ClarificationResponse]
        ] = []
        self.current_url: Optional[str] = None
        self.trace_id = str(uuid.uuid4())

        # Element cache: Maps descriptions to found selectors
        self.element_cache: Dict[str, List[Dict[str, Any]]] = {}

        # Page catalog for recon mode
        self.page_catalog: List[Dict[str, str]] = []

        # Concurrency guard: only one coroutine may await runner_ws.receive_json() at a time.
        self._runner_io_lock = asyncio.Lock()

        # Tool definitions (sanitized for Anthropic) and a mapping back to internal names
        self.tools, self._tool_name_map = self._create_tool_definitions()

        # Initialize pending screenshots list for proper image handling
        self._pending_screenshots: List[Dict[str, Any]] = []

        # DOM tracking for hybrid element location
        self.latest_dom_snapshot: Optional[Dict[str, Any]] = None
        self.dom_snapshot_timestamp: Optional[datetime] = None

        # Hybrid cache for combined coordinate+description lookups
        self.hybrid_cache: Dict[str, Dict[str, Any]] = {}

        # TRACE: Step 8 - TestGeneratorAgent initialized
        logger.info(
            "🔍 [AI_NL_TRACE] Step 8: TestGeneratorAgent initialized",
            job_id=job_id,
            goal=goal,
            goal_length=len(goal),
            goal_preview=goal[:50] if len(goal) > 50 else goal,
            full_goal=goal,
            contains_period="." in goal,
            contains_then="then" in goal.lower(),
            contains_reload="reload" in goal.lower(),
            contains_and="and" in goal.lower(),
            base_url=base_url,
            trace_id=self.trace_id,
            variable_count=len(self.variables),
        )

    async def _send_chat_message(
        self,
        message_type: str,
        content: str,
        metadata: Optional[Dict[str, Any]] = None,
        code_block: Optional[Dict[str, Any]] = None,
        expandable_details: Optional[Dict[str, Any]] = None,
        table_data: Optional[List[Dict[str, Any]]] = None,
        parent_call_id: Optional[str] = None,
        result_kind: Optional[str] = None,
        payload: Optional[Dict[str, Any]] = None,
        step_details: Optional[Dict[str, Any]] = None,
    ) -> str:
        """
        Send a unified chat message to the UI.

        Args:
            message_type: Type of message ('reasoning', 'tool_call', 'tool_result', 'text', 'error', etc.)
            content: Main message content
            metadata: Additional metadata (icon, duration, status, etc.)
            code_block: Code to display (language, code)
            expandable_details: Details that can be expanded (title, content)
            table_data: Tabular data to display
            parent_call_id: For tool_result messages, the ID of the parent tool_call
            result_kind: For tool_result messages, the type of result (page_info, element_candidates, etc.)
            payload: For tool_result messages, the actual result data
            step_details: For test step messages, structured step information

        Returns:
            str: The generated message ID
        """
        message_id = str(uuid.uuid4())
        message: Dict[str, Any] = {
            "event": "agent_message",
            "data": {
                "id": message_id,
                "type": message_type,
                "content": content,
                "timestamp": datetime.utcnow().isoformat(),
                "metadata": metadata or {},
            },
        }

        if code_block:
            message["data"]["code_block"] = code_block

        if expandable_details:
            message["data"]["expandable_details"] = expandable_details

        if table_data:
            message["data"]["table_data"] = table_data

        if parent_call_id:
            message["data"]["parent_call_id"] = parent_call_id

        if result_kind:
            message["data"]["result_kind"] = result_kind

        if payload:
            message["data"]["payload"] = payload

        if step_details:
            message["data"]["step_details"] = step_details

        await self.ui_ws.send_json(message)

        # Add logging to debug correlation
        logger.info(
            "Sent chat message to UI",
            message_id=message_id,
            message_type=message_type,
            parent_call_id=parent_call_id,
            result_kind=result_kind,
            has_payload=bool(payload),
            full_message=message,
        )

        return message_id

    def _generate_tool_code(self, step_type: str, payload: Dict[str, Any]) -> str:
        """Generate JavaScript/Playwright code representation for tool calls."""
        if step_type == "NAVIGATE":
            url = payload.get("url", "")
            return f'// Navigate to URL\nawait page.goto("{url}");'
        elif step_type == "CLICK":
            selector = payload.get("targetDescription", payload.get("selector", ""))
            return f'// Click element\nawait page.click("{selector}");'
        elif step_type == "TYPE":
            selector = payload.get("targetDescription", payload.get("selector", ""))
            text = payload.get("text", payload.get("value", ""))
            return f'// Type text\nawait page.fill("{selector}", "{text}");'
        elif step_type == "SELECT":
            selector = payload.get("targetDescription", payload.get("selector", ""))
            value = payload.get("value", payload.get("optionValue", ""))
            return (
                f'// Select option\nawait page.selectOption("{selector}", "{value}");'
            )
        elif step_type == "AI_ASSERTION":
            assertion = payload.get("assertion", "")
            return f'// AI Assertion\nawait assertThat(page).toMatchAI("{assertion}");'
        elif step_type == "SCREENSHOT":
            return "// Take screenshot\nconst screenshot = await page.screenshot();"
        elif step_type == "GET_PAGE_INFO":
            return "// Get page info\nconst pageInfo = await page.evaluate(() => ({\n  url: window.location.href,\n  title: document.title\n}));"
        else:
            # Generic representation
            return f"// {step_type}\nawait page.{step_type.lower()}({json.dumps(payload, indent=2)});"

    def _create_tool_definitions(self) -> Tuple[List[Dict[str, Any]], Dict[str, str]]:
        """Create tool definitions for the agent.

        Returns a tuple `(sanitized_tools, mapping)` where `sanitized_tools` is the list passed
        to Anthropic and `mapping` maps sanitized names back to internal dot-syntax names.
        """

        mapping: Dict[str, str] = {}

        def _add_tool(definition: Dict[str, Any]) -> None:
            internal_name = definition["name"]
            sanitized_name = _sanitize_tool_name(internal_name)
            mapping[sanitized_name] = internal_name
            definition["name"] = sanitized_name  # mutate in place for Anthropic
            sanitized_tools.append(definition)

        sanitized_tools: List[Dict[str, Any]] = []

        # ===== EXPLORATION TOOLS =====
        base_tools = [
            {
                "name": ToolName.EXPLORE_CLICK,
                "description": "Click an element during exploration to understand the app (doesn't add to final test). Can use either natural language selector or x,y coordinates.",
                "input_schema": {
                    "type": "object",
                    "properties": {
                        "selector": {
                            "type": "string",
                            "description": (
                                "Natural language description of the element to click. "
                                "GOOD: 'Submit button', 'Login link', 'Email field'. "
                                "BAD: 'button[type=submit]', '#login', 'input.email'. "
                                "Describe it like you would tell a human!"
                            ),
                        },
                        "x": {
                            "type": "number",
                            "description": "X coordinate (pixel) to click, if no selector can be determined",
                        },
                        "y": {
                            "type": "number",
                            "description": "Y coordinate (pixel) to click, if no selector can be determined",
                        },
                    },
                    "required": [],
                },
            },
            {
                "name": ToolName.EXPLORE_GET_PAGE_INFO,
                "description": "Get information about the current page (title, URL, form fields, buttons, etc.)",
                "input_schema": {"type": "object", "properties": {}},
            },
            {
                "name": ToolName.EXPLORE_FIND_ELEMENTS,
                "description": "Find specific elements matching a description (requires specific search terms like 'login button', 'email input field', etc. - avoid generic terms)",
                "input_schema": {
                    "type": "object",
                    "properties": {
                        "description": {
                            "type": "string",
                            "description": (
                                "Natural language description of elements to find. "
                                "GOOD: 'Submit button', 'Email input field', 'keyword text input', 'Login form'. "
                                "BAD: '#submit', 'input[type=email]', 'form.login'. "
                                "⚠️ BE SPECIFIC about element types:\n"
                                "- For text inputs: 'email INPUT field', 'keyword TEXT input', 'search TEXT box'\n"
                                "- For dropdowns: 'country DROPDOWN', 'state SELECT menu', 'language PICKER'\n"
                                "- Include visual cues: 'input with placeholder it ticket', 'field labeled Keywords'\n"
                                "Think: How would you describe this to someone over the phone who can't see the screen?"
                            ),
                        }
                    },
                    "required": ["description"],
                },
            },
            {
                "name": ToolName.EXPLORE_GET_CLICKABLE_ELEMENTS,
                "description": "Get all clickable/interactive elements on the current page (buttons, links, inputs, etc.) - use this for initial discovery",
                "input_schema": {
                    "type": "object",
                    "properties": {},
                },
            },
            {
                "name": ToolName.EXPLORE_SCREENSHOT,
                "description": "Take a screenshot during exploration - provides visual context of the current page state for analysis",
                "input_schema": {
                    "type": "object",
                    "properties": {
                        "fullPage": {
                            "type": "boolean",
                            "description": "Whether to capture the entire page (true) or just the visible viewport (false). Default varies by runner version.",
                            "default": False,
                        }
                    },
                },
            },
            {
                "name": ToolName.EXPLORE_GET_PAGE_TEXT,
                "description": "Extract all visible text content from the current page with structure (headings, paragraphs, links)",
                "input_schema": {
                    "type": "object",
                    "properties": {
                        "maxLength": {
                            "type": "number",
                            "description": "Maximum text length to extract (0 = unlimited)",
                            "default": 5000,
                        },
                        "includeHeadings": {
                            "type": "boolean",
                            "description": "Include heading structure",
                            "default": True,
                        },
                    },
                },
            },
        ]

        for tool_def in base_tools:
            _add_tool(tool_def)

        # ===== TEST STEP TOOLS =====
        # Generate test step tools dynamically from loaded verbs
        for verb in AVAILABLE_TEST_VERBS:
            tool_name = create_test_step_tool_name(verb)
            fields = get_test_step_fields(verb)

            # Build properties from field definitions
            properties = {
                "title": {"type": "string", "description": "Optional step title"}
            }
            required = []

            for field_name, field_def in fields.items():
                if field_name == "title":
                    continue  # Already added

                prop_def = {"type": field_def.get("type", "string")}

                # Add description with enhanced guidance for targetDescription
                if field_name == "targetDescription":
                    prop_def["description"] = (
                        "Natural language description of the element. "
                        "Use plain English like 'username field', 'Submit button', 'country dropdown'. "
                        "DO NOT use CSS selectors or technical syntax!"
                    )
                elif "label" in field_def:
                    prop_def["description"] = field_def["label"]

                # Handle enums
                if field_def.get("type", "").startswith("enum("):
                    enum_values = field_def["type"][5:-1].split(",")
                    prop_def["type"] = "string"
                    prop_def["enum"] = enum_values

                properties[field_name] = prop_def

                # Add to required if not optional
                if (
                    not field_def.get("optional", False)
                    and field_name != "cache"
                    and field_name != "selectorMode"
                ):
                    required.append(field_name)

            # Create tool definition with enhanced descriptions for TYPE, CLICK, and NAVIGATE
            if verb == "NAVIGATE":
                tool_def = {
                    "name": tool_name,
                    "description": (
                        f"Add a {verb} step to the final test. "
                        "⚠️ CRITICAL RESTRICTION: This tool can ONLY navigate to the base URL. "
                        "Any attempt to navigate to other URLs will be rejected.\n"
                        "✅ ALLOWED: Navigate to the base URL at the start of your test\n"
                        "❌ FORBIDDEN: Navigate to any other URL\n"
                        "To reach other pages, you MUST click through the UI using test_step.click. "
                        "Find links, buttons, and navigation elements to click. This ensures your test "
                        "behaves like a real user would."
                    ),
                    "input_schema": {
                        "type": "object",
                        "properties": properties,
                        "required": required,
                    },
                }
            elif verb == "TYPE":
                tool_def = {
                    "name": tool_name,
                    "description": (
                        f"Add a {verb} step to the final test. "
                        "IMPORTANT: Use NATURAL LANGUAGE to describe the input field!\n"
                        "GOOD examples: 'username input field', 'email address field', 'search box', 'password field', 'keyword input field'\n"
                        "BAD examples: 'input#username', '#email', 'input[type=password]', 'form input:first-child'\n"
                        "⚠️ CRITICAL: When looking for text inputs, be VERY specific:\n"
                        "- 'keyword input field' NOT 'keyword field' (which might match a dropdown)\n"
                        "- 'search text box' NOT 'search box' (which might match a container)\n"
                        "- Look for placeholder text: 'input with placeholder it ticket'"
                    ),
                    "input_schema": {
                        "type": "object",
                        "properties": properties,
                        "required": required,
                    },
                }
            elif verb == "CLICK":
                tool_def = {
                    "name": tool_name,
                    "description": (
                        f"Add a {verb} step to the final test. "
                        "You can click in TWO ways:\n"
                        "1. NATURAL LANGUAGE (preferred): Describe what you want to click\n"
                        "   - GOOD: 'Submit button', 'Login button', 'Next page link'\n"
                        "   - BAD: 'button[type=submit]', '#login-btn', 'a.next-page'\n"
                        "2. PIXEL COORDINATES: When elements can't be described\n"
                        "   - Set targetType='coordinates' and provide x, y values\n"
                        "   - Useful for canvas, images, or complex UI elements"
                    ),
                    "input_schema": {
                        "type": "object",
                        "properties": properties,
                        "required": required,
                    },
                }
            elif verb == "SELECT":
                tool_def = {
                    "name": tool_name,
                    "description": (
                        f"Add a {verb} step to the final test. "
                        "IMPORTANT: Use NATURAL LANGUAGE to describe the dropdown/select element!\n"
                        "GOOD examples: 'country dropdown', 'state selection', 'language picker', 'timezone selector'\n"
                        "BAD examples: 'select#country', '#state-select', 'select[name=language]'"
                    ),
                    "input_schema": {
                        "type": "object",
                        "properties": properties,
                        "required": required,
                    },
                }
            else:
                tool_def = {
                    "name": tool_name,
                    "description": f"Add a {verb} step to the final test",
                    "input_schema": {
                        "type": "object",
                        "properties": properties,
                        "required": required,
                    },
                }

            _add_tool(tool_def)

        # ===== REPORT BUG TOOL (for edge_case mode) =====
        if self.mode == AgentMode.EDGE_CASE:
            report_bug_tool = {
                "name": "test_step.report_bug",
                "description": "Report a bug or unexpected behavior you've discovered during testing",
                "input_schema": {
                    "type": "object",
                    "properties": {
                        "description": {
                            "type": "string",
                            "description": "Clear description of the bug or unexpected behavior",
                        },
                        "severity": {
                            "type": "string",
                            "enum": ["low", "medium", "high", "critical"],
                            "description": "Severity of the bug",
                        },
                        "reproductionSteps": {
                            "type": "array",
                            "items": {"type": "string"},
                            "description": "Step-by-step instructions to reproduce the bug",
                        },
                    },
                    "required": ["description", "severity", "reproductionSteps"],
                },
            }
            _add_tool(report_bug_tool)

        # ===== SPECIAL TOOLS =====
        # special_tool = {
        #     "name": ToolName.ASK_HUMAN,
        #     "description": "Ask the user for clarification when ambiguous or stuck. Use sparingly.",
        #     "input_schema": {
        #         "type": "object",
        #         "properties": {
        #             "question": {
        #                 "type": "string",
        #                 "description": "The specific question to ask the user",
        #             },
        #             "options": {
        #                 "type": "array",
        #                 "items": {"type": "string"},
        #                 "description": "Optional list of choices",
        #             },
        #             "context": {
        #                 "type": "string",
        #                 "description": "Additional context about why you're asking",
        #             },
        #         },
        #         "required": ["question"],
        #     },
        # }

        # _add_tool(special_tool)

        # ===== AGENT CONTROL TOOLS =====
        if self.mode == AgentMode.NL_EXECUTION:
            # For NL execution, agent.finish accepts verdict parameters
            finish_tool = {
                "name": "agent.finish",
                "description": "Report the final test execution verdict. Call this exactly once when test execution is complete.",
                "input_schema": {
                    "type": "object",
                    "properties": {
                        "success": {
                            "type": "boolean",
                            "description": "True if the test PASSED, false if it FAILED",
                        },
                        "summary": {
                            "type": "string",
                            "description": "Clear summary of what was tested and the result",
                        },
                        "error": {
                            "type": "string",
                            "description": "Error message if the test failed (optional)",
                        },
                    },
                    "required": ["success", "summary"],
                },
            }
        elif self.mode == AgentMode.AI_NL_EXECUTION:
            # For AI_NL_EXECUTION, emphasize completion of ALL actions
            finish_tool = {
                "name": "agent.finish",
                "description": "Call this tool ONLY after creating ALL test steps mentioned in the goal. CRITICAL: Count your test steps vs required actions. If goal says 'do X then Y', ensure you have steps for BOTH X and Y before calling this.",
                "input_schema": {"type": "object", "properties": {}},
            }
        else:
            # For other modes, no arguments needed
            finish_tool = {
                "name": "agent.finish",
                "description": "Call this tool (with no arguments) **exactly once** when the test is fully generated and needs no further iterations.",
                "input_schema": {"type": "object", "properties": {}},
            }

        _add_tool(finish_tool)

        return sanitized_tools, mapping

    def _format_test_step_tools_list(self) -> str:
        """Format the list of available test step tools for the system prompt."""
        lines = []
        for verb in AVAILABLE_TEST_VERBS[:10]:  # Show first 10 most common
            tool_name = _sanitize_tool_name(create_test_step_tool_name(verb))
            lines.append(f"   - {tool_name} - Add {verb} step to test")

        if len(AVAILABLE_TEST_VERBS) > 10:
            lines.append(
                f"   - ... and {len(AVAILABLE_TEST_VERBS) - 10} more test step types"
            )

        return "\n".join(lines)

    def _format_exploration_tools_list(self) -> str:
        """Return bullet list for exploration tools (sanitized names)."""

        return "\n".join(
            f"   - {_sanitize_tool_name(t)} - {desc}"
            for t, desc in [
                # REMOVED: exploration_navigate - all navigation through UI clicks only
                (ToolName.EXPLORE_CLICK, "Click to explore and navigate"),
                (ToolName.EXPLORE_GET_PAGE_INFO, "Get page information"),
                (ToolName.EXPLORE_GET_PAGE_TEXT, "Extract visible text content"),
                (ToolName.EXPLORE_GET_CLICKABLE_ELEMENTS, "Get all clickable elements"),
                (ToolName.EXPLORE_FIND_ELEMENTS, "Find specific elements"),
                (ToolName.EXPLORE_SCREENSHOT, "Take screenshots for visual context"),
            ]
        )

    async def _execute_browser_step(
        self, step_type: str, payload: Dict[str, Any]
    ) -> StepExecutionResult:
        """Execute a step in the browser via the runner WebSocket."""
        logger.info(
            "[_execute_browser_step] Starting execution",
            step_type=step_type,
            payload=payload,
        )

        try:
            # Check if payload is already wrapped with an 'args' key and unwrap it
            # This can happen when Claude wraps tool arguments
            if (
                "args" in payload
                and isinstance(payload["args"], dict)
                and len(payload) == 1
            ):
                logger.info(
                    "[_execute_browser_step] Unwrapping nested args structure",
                    original_payload=payload,
                    unwrapped_payload=payload["args"],
                )
                payload = payload["args"]

            # Build the step command
            command_id = str(uuid.uuid4())
            step_cmd = {
                "type": step_type,  # Control channel format uses "type" field
                "id": command_id,
                "timestamp": datetime.utcnow().isoformat(),
                "args": payload,  # Runner expects args in a separate field
            }

            # Wrap the command for control channel format
            wrapped_cmd = {"cmd": step_cmd, "timestamp": datetime.utcnow().isoformat()}

            # Lists to accumulate special events
            accumulated_data = {}

            # Send + receive are done under the same lock to prevent concurrent
            # reads on the WebSocket connection (aiohttp forbids this).
            async with self._runner_io_lock:
                logger.info(
                    "SEND to runner via control channel",
                    step=step_type,
                    payload=payload,
                    cmd_id=step_cmd["id"],
                    wrapped_format=True,
                    full_message=wrapped_cmd,
                )
                logger.info(
                    f"[DEBUG] About to send wrapped command: {json.dumps(wrapped_cmd, indent=2)}"
                )
                await self.runner_ws.send_json(wrapped_cmd)
                logger.info(
                    "[DEBUG] Command sent successfully, waiting for response..."
                )

                # Wait for response with timeout, collecting special events
                logger.info("Waiting for response from runner (timeout=30s)...")

                # For certain commands, we may receive multiple messages
                start_time = asyncio.get_event_loop().time()
                timeout = 30.0

                while True:
                    remaining_time = timeout - (
                        asyncio.get_event_loop().time() - start_time
                    )
                    if remaining_time <= 0:
                        raise asyncio.TimeoutError()

                    response = await asyncio.wait_for(
                        self.runner_ws.receive_json(), timeout=remaining_time
                    )

                    # logger.info(
                    #     "RECV from runner",
                    #     response_event=response.get("event"),
                    #     response_status=response.get("status"),
                    #     response_type=response.get("type"),
                    #     has_data=bool(response.get("data")),
                    #     has_error=bool(response.get("error")),
                    #     full_response=str(response)[:200] + "..."
                    #     if len(str(response)) > 200
                    #     else str(response),
                    # )

                    # Check for speciNal events
                    if response.get("event") == "page_info":
                        accumulated_data["page_info"] = {
                            "url": response.get("url"),
                            "title": response.get("title"),
                            "viewport": response.get("viewport"),
                            "domSnapshot": response.get("domSnapshot"),
                        }
                        logger.info(
                            "RECV from runner for page info",
                            response_event=response.get("event"),
                            response_status=response.get("status"),
                            response_type=response.get("type"),
                            has_data=bool(response.get("data")),
                            has_error=bool(response.get("error")),
                            full_response=str(response)[:200] + "..."
                            if len(str(response)) > 200
                            else str(response),
                        )
                        # Continue waiting for command_status
                        continue

                    elif response.get("event") == "element_candidates":
                        accumulated_data["element_candidates"] = {
                            "pattern": response.get("pattern"),
                            "elements": response.get("elements", []),
                        }
                        logger.info(
                            "RECV from runner for element candidates",
                            response_event=response.get("event"),
                            response_status=response.get("status"),
                            response_type=response.get("type"),
                            has_data=bool(response.get("data")),
                            has_error=bool(response.get("error")),
                            full_response=str(response)[:200] + "..."
                            if len(str(response)) > 200
                            else str(response),
                        )
                        # Continue waiting for command_status
                        continue

                    # This is the final command_status response
                    elif response.get("event") == "command_status":
                        # Check if this is the response we're waiting for
                        if response.get("id") != command_id:
                            logger.debug(
                                "Received response for different command",
                                expected_id=command_id,
                                received_id=response.get("id"),
                                verb=response.get("verb"),
                            )
                            # Continue waiting for our command
                            continue

                        logger.info(
                            "RECV from runner for command status",
                            response_event=response.get("event"),
                            response_status=response.get("status"),
                            response_type=response.get("type"),
                            has_data=bool(response.get("data")),
                            has_error=bool(response.get("error")),
                            full_response=str(response)[:200] + "..."
                            if len(str(response)) > 200
                            else str(response),
                        )
                        break

                    # Unexpected event type
                    else:
                        # logger.warning(
                        #     f"Unexpected event type: {response.get('event')}"
                        # )
                        # Continue waiting for command_status
                        continue

                # Debug log for unexpected responses
                if response.get("type") == "ping":
                    logger.debug("Runner returned raw ping (unexpected):", response)

            # Process response
            if response.get("event") == "command_status":
                logger.info(
                    "[_execute_browser_step] Processing command_status response",
                    step_type=step_type,
                    status=response.get("status"),
                    has_data=bool(response.get("data")),
                    has_store=bool(response.get("store")),
                    store_keys=list(response.get("store", {}).keys())
                    if response.get("store")
                    else [],
                    response_keys=list(response.keys()),
                )

                # Forward runner status to UI
                await self.ui_ws.send_json(
                    {
                        "event": "runner_status",
                        "data": response,
                        "timestamp": datetime.utcnow().isoformat(),
                    }
                )

                # Check if this is a successful navigation disguised as an error
                error_msg = response.get("error") or ""
                is_navigation_context_error = (
                    error_msg
                    and "execution context" in error_msg.lower()
                    and "destroyed" in error_msg.lower()
                )

                # Special handling for navigation-related "errors" that are actually successes
                if is_navigation_context_error and step_type in [
                    "CLICK",
                    "NAVIGATE",
                    "GOTO",
                ]:
                    # This error typically means the page navigated successfully
                    logger.info(
                        "[_execute_browser_step] Detected navigation context error - treating as success",
                        step_type=step_type,
                        error=error_msg,
                    )
                    success = True
                else:
                    success = (
                        response.get("status") == "success"
                        or response.get("status") == "passed"
                    )

                # --- Merge runner payloads ---
                response_data = response.get("data", {}) or {}

                # Always merge store → data (store carries selector/info)
                if response.get("store"):
                    response_data.update(response["store"])

                logger.info(
                    "[_execute_browser_step] Before merging accumulated data",
                    step_type=step_type,
                    response_data_keys=list(response_data.keys())
                    if response_data
                    else [],
                    accumulated_data_keys=list(accumulated_data.keys())
                    if accumulated_data
                    else [],
                    has_accumulated_data=bool(accumulated_data),
                )

                if accumulated_data:
                    response_data.update(accumulated_data)
                    logger.info(
                        "[_execute_browser_step] After merging accumulated data",
                        step_type=step_type,
                        merged_data_keys=list(response_data.keys()),
                        merged_data=response_data,
                    )

                # Extract screenshot from either top-level or store field
                screenshot = response.get("screenshot")
                if not screenshot and response.get("store"):
                    screenshot = response.get("store", {}).get("screenshot")

                # Debug logging for GET_PAGE_INFO responses
                if step_type == "GET_PAGE_INFO":
                    logger.info(
                        "[_execute_browser_step] GET_PAGE_INFO result structure",
                        has_data=bool(response_data),
                        data_keys=list(response_data.keys()) if response_data else [],
                        has_page_info="page_info" in response_data
                        if response_data
                        else False,
                        page_info_keys=list(response_data.get("page_info", {}).keys())
                        if response_data and "page_info" in response_data
                        else [],
                        raw_response_data=response_data,
                    )

                # Clear the error message if we determined it's a navigation success
                final_error = response.get("error")
                if is_navigation_context_error and success:
                    final_error = None
                    # Add a note in the data about the navigation
                    if not response_data:
                        response_data = {}
                    response_data["navigation_occurred"] = True
                    response_data[
                        "navigation_note"
                    ] = "Page navigation detected (execution context was destroyed)"

                result = StepExecutionResult(
                    success=success,
                    error=final_error,
                    data=response_data,
                    screenshot=screenshot,
                    html=response.get("html"),
                )

                logger.info(
                    "[_execute_browser_step] Returning result",
                    step_type=step_type,
                    success=result.success,
                    has_data=bool(result.data),
                    data_keys=list(result.data.keys()) if result.data else [],
                    error=result.error,
                    navigation_occurred=result.data.get("navigation_occurred")
                    if result.data
                    else False,
                )

                return result
            else:
                return StepExecutionResult(
                    success=False,
                    error=f"Unexpected response type: {response.get('event')}",
                )

        except asyncio.TimeoutError:
            return StepExecutionResult(success=False, error="Step execution timed out")
        except Exception as e:
            import traceback

            traceback.print_exc()
            logger.error(
                "Browser step execution failed", error=str(e), step_type=step_type
            )
            return StepExecutionResult(success=False, error=str(e))

    async def _select_best_element(
        self, candidates: List[Dict[str, Any]], description: str
    ) -> Dict[str, Any]:
        """Use AI to select the best matching element from candidates."""
        try:
            # Prepare the request
            import aiohttp

            async with aiohttp.ClientSession() as session:
                async with session.post(
                    f"{settings.BACKEND_URL}/api/v1/ai/choose-element",
                    json={"candidates": candidates, "description": description},
                    headers={
                        "Content-Type": "application/json",
                        "Accept": "application/json",
                        # Add auth headers if needed
                        "X-Runner-API-Key": settings.RUNNER_API_KEY,
                    },
                ) as response:
                    if response.status == 200:
                        result = await response.json()
                        selected = result.get("selected")
                        if selected is None:
                            return {}
                        return selected  # type: ignore[no-any-return]
                    else:
                        logger.error(
                            "Failed to call choose-element endpoint",
                            status=response.status,
                            response=await response.text(),
                        )
                        # Fallback to highest confidence
                        return max(candidates, key=lambda c: c.get("confidence", 0))

        except Exception as e:
            logger.error(
                "Error calling element selection API",
                error=str(e),
                description=description,
                candidates_count=len(candidates),
            )
            # Fallback to highest confidence candidate
            return max(candidates, key=lambda c: c.get("confidence", 0))

    async def _ask_human(self, request: ClarificationRequest) -> ClarificationResponse:
        """Request clarification from the user via WebSocket."""
        try:
            self.state = AgentState.WAITING_FOR_CLARIFICATION

            # Update database with clarification question
            from backend.app.core.db import get_db
            from backend.app.features.ai.models import DraftTest, DraftTestStatus

            db = next(get_db())
            try:
                draft = db.query(DraftTest).filter_by(job_id=self.job_id).first()
                if draft:
                    draft.status = DraftTestStatus.WAITING_CLARIFICATION.value
                    draft.clarification_question = request.question
                    db.commit()
                    logger.info(
                        "Updated draft with clarification",
                        job_id=self.job_id,
                        question=request.question,
                    )
            except Exception as e:
                logger.error("Failed to update draft with clarification", error=str(e))
            finally:
                db.close()

            # Send clarification request to UI
            await self.ui_ws.send_json(
                {
                    "event": "clarification_needed",
                    "data": {
                        "question": request.question,
                        "options": request.options,
                        "context": request.context,
                    },
                    "timestamp": datetime.utcnow().isoformat(),
                }
            )

            # Wait for response
            response = await asyncio.wait_for(
                self.ui_ws.receive_json(),
                timeout=300.0,  # 5 minute timeout for human response
            )

            if response.get("event") == "clarification_answer":
                # Clear clarification question in database
                db = next(get_db())
                try:
                    draft = db.query(DraftTest).filter_by(job_id=self.job_id).first()
                    if draft:
                        draft.status = DraftTestStatus.GENERATING.value
                        draft.clarification_question = None
                        db.commit()
                        logger.info(
                            "Cleared clarification question", job_id=self.job_id
                        )
                except Exception as e:
                    logger.error("Failed to clear clarification", error=str(e))
                finally:
                    db.close()

                return ClarificationResponse(answer=response.get("answer", ""))
            else:
                raise ValueError(f"Unexpected response: {response}")

        except asyncio.TimeoutError as e:
            raise Exception("Human clarification timed out") from e
        finally:
            self.state = AgentState.EXPLORING

    async def _handle_tool_use(
        self, tool_name: str, tool_input: Dict[str, Any]
    ) -> Dict[str, Any]:
        """Handle tool execution based on the tool name."""

        logger.info(
            "[TOOL_USE_START] Handling tool execution",
            tool_name=tool_name,
            tool_input=tool_input,
            is_test_step=tool_name.startswith("test_step."),
            is_exploration=tool_name.startswith("exploration."),
            is_finish=tool_name == "agent.finish",
            current_steps_count=len(self.final_steps),
            current_step_types=[s.get("type") for s in self.final_steps],
            mode=self.mode.value,
            goal=self.goal,
        )

        # Handle exploration tools
        if tool_name.startswith("exploration."):
            return await self._handle_exploration_tool(tool_name, tool_input)

        # Handle special test step tool: report_bug
        elif tool_name == "test_step.report_bug":
            return await self._handle_report_bug_tool(tool_input)

        # Handle test step tools
        elif tool_name.startswith("test_step."):
            return await self._handle_test_step_tool(tool_name, tool_input)

        # Handle special tools
        elif tool_name == ToolName.ASK_HUMAN:
            request = ClarificationRequest(**tool_input)
            response = await self._ask_human(request)
            self.clarifications.append((request, response))
            return {"answer": response.answer}

        # Agent signals completion
        elif tool_name == "agent.finish":
            # Log current test state
            logger.info(
                "Agent called finish - current test state",
                mode=self.mode.value,
                test_steps_count=len(self.final_steps),
                test_steps=[
                    {"type": step.get("type"), "title": step.get("title", "")}
                    for step in self.final_steps
                ],
                goal=self.goal,
                goal_lower=self.goal.lower(),
                has_reload_in_goal="reload" in self.goal.lower()
                or "refresh" in self.goal.lower(),
                has_then_in_goal="then" in self.goal.lower(),
            )

            # For AI_NL_EXECUTION mode, trust the AI to complete all required actions
            # The prompting has been enhanced to ensure the AI understands it must complete ALL actions
            # Removed hardcoded validation - the AI uses its judgment based on clear instructions
            if self.mode == AgentMode.AI_NL_EXECUTION:
                logger.info(
                    "[AGENT_FINISH] AI decided goal is complete",
                    goal=self.goal,
                    total_steps_created=len(self.final_steps),
                    step_types_created=[s.get("type") for s in self.final_steps],
                    steps_summary=[
                        {"index": i, "type": s.get("type"), "title": s.get("title", "")}
                        for i, s in enumerate(self.final_steps)
                    ],
                )

            self.state = AgentState.COMPLETE

            # For NL_EXECUTION mode, capture the verdict
            if self.mode == AgentMode.NL_EXECUTION:
                # Store the verdict in a special field for retrieval
                self.nl_execution_result = {
                    "success": tool_input.get("success", False),
                    "summary": tool_input.get("summary", "Test execution completed"),
                    "error": tool_input.get("error"),
                }
                logger.info(
                    "NL test execution verdict captured",
                    verdict=self.nl_execution_result,
                )

            # For SYNTH mode, capture the discovered flows
            elif self.mode == AgentMode.SYNTH:
                # Store flows for retrieval
                self.discovered_flows = tool_input.get("flows", [])
                logger.info(
                    "Flow synthesis completed",
                    flow_count=len(self.discovered_flows),
                    flows=self.discovered_flows[:3],  # Log first 3
                )

            return {"ack": True}

        else:
            raise ValueError(f"Unknown tool: {tool_name}")

    def _validate_goal_completion(self) -> Dict[str, Any]:
        """[DEPRECATED] This method used hardcoded heuristics to validate goal completion.

        We now trust the AI to complete all required actions based on enhanced prompting.
        This method now always returns success to maintain compatibility.
        """
        # NOTE: This method is no longer used - we trust the AI's judgment
        return {"complete": True, "missing_actions": [], "completed_actions": []}

    def _get_latest_dom_snapshot(self) -> Optional[str]:
        """Get the most recent DOM snapshot if it's fresh enough."""
        from datetime import timezone

        # Check if we have a recent snapshot (< 30 seconds old)
        if (
            self.latest_dom_snapshot
            and self.dom_snapshot_timestamp
            and (datetime.now() - self.dom_snapshot_timestamp).seconds < 30
        ):
            snapshot = self.latest_dom_snapshot.get("domSnapshot")
            return snapshot if isinstance(snapshot, str) else None

        # Otherwise, look in exploration history
        for action in reversed(self.exploration_history):
            if action.get("tool") == "exploration.get_page_info":
                result = action.get("result", {})
                if result.get("success") and result.get("data"):
                    page_info = result["data"].get("page_info", {})
                    timestamp = action.get("timestamp")

                    # Parse timestamp and check freshness
                    if timestamp:
                        try:
                            action_time = datetime.fromisoformat(
                                timestamp.replace("Z", "+00:00")
                            )
                            if (datetime.now(timezone.utc) - action_time).seconds < 30:
                                dom_snapshot = page_info.get("domSnapshot")
                                return (
                                    dom_snapshot
                                    if isinstance(dom_snapshot, str)
                                    else None
                                )
                        except Exception:
                            pass

        return None

    def _update_dom_snapshot(self, page_info: Dict[str, Any]) -> None:
        """Update the cached DOM snapshot."""
        self.latest_dom_snapshot = page_info
        self.dom_snapshot_timestamp = datetime.now()

    def _cache_hybrid_result(
        self, selector: str, x: float, y: float, locate_response: Dict[str, Any]
    ) -> None:
        """Cache hybrid location results."""
        cache_key = f"{selector}@{x},{y}@{self.latest_dom_snapshot.get('url', '') if self.latest_dom_snapshot else ''}"

        self.hybrid_cache[cache_key] = {
            "selector": locate_response.get("selector")
            or locate_response.get("elementDescriptor"),
            "bbox": locate_response.get("bbox") or locate_response.get("boundingBox"),
            "description": selector,
            "coordinates": {"x": x, "y": y},
            "page_context": {
                "url": self.latest_dom_snapshot.get("url")
                if self.latest_dom_snapshot
                else None,
                "title": self.latest_dom_snapshot.get("title")
                if self.latest_dom_snapshot
                else None,
                "timestamp": datetime.now().isoformat(),
            },
        }

        # Also update regular cache for backward compatibility
        if selector not in self.element_cache:
            self.element_cache[selector] = []
        self.element_cache[selector].append(locate_response)

    async def _handle_exploration_tool(
        self, tool_name: str, tool_input: Dict[str, Any]
    ) -> Dict[str, Any]:
        """Handle exploration tools for gathering information."""

        # NEW: Unwrap if Claude wrapped in "args"
        if "args" in tool_input and isinstance(tool_input["args"], dict):
            logger.info(
                "[_handle_test_step_tool] Unwrapping nested args from Claude",
                original_tool_input=tool_input,
                unwrapped_tool_input=tool_input["args"],
            )
            tool_input = tool_input["args"]  # Use the inner args

        # Handle hybrid element location for CLICK
        if tool_name == ToolName.EXPLORE_CLICK:
            # Check if both description and coordinates are provided
            if (
                tool_input.get("selector")
                and tool_input.get("x") is not None
                and tool_input.get("y") is not None
            ):
                # Get latest DOM snapshot
                dom = (
                    self.latest_dom_snapshot.get("domSnapshot")
                    if self.latest_dom_snapshot
                    else None
                )
                if not dom:
                    logger.warning("No DOM snapshot available for hybrid location")
                else:
                    # Use locate endpoint for hybrid resolution if we have DOM
                    try:
                        # Call the locate endpoint with hybrid hint
                        import httpx

                        async with httpx.AsyncClient() as client:
                            locate_response = await client.post(
                                f"{settings.BACKEND_URL}/api/v1/ai/locate",
                                json={
                                    "hint": {
                                        "kind": "hybrid",
                                        "x": tool_input["x"],
                                        "y": tool_input["y"],
                                        "text": tool_input["selector"],
                                    },
                                    "html": dom,
                                    "page_context": {
                                        "url": self.latest_dom_snapshot.get("url")
                                        if self.latest_dom_snapshot
                                        else "",
                                        "title": self.latest_dom_snapshot.get("title")
                                        if self.latest_dom_snapshot
                                        else "",
                                        "timestamp": datetime.now().isoformat(),
                                    },
                                },
                                headers={
                                    "Authorization": f"Bearer {settings.ANTHROPIC_API_KEY}"
                                },  # Use appropriate auth
                            )

                        if locate_response.status_code == 200:
                            locate_data = locate_response.json()
                            resolved_selector = locate_data.get(
                                "elementDescriptor"
                            ) or locate_data.get("primarySelector")

                            if resolved_selector:
                                # Update tool_input with resolved selector
                                tool_input["selector"] = resolved_selector
                                # Cache the result
                                self._cache_hybrid_result(
                                    tool_input["selector"],
                                    tool_input["x"],
                                    tool_input["y"],
                                    locate_data,
                                )
                                logger.info(
                                    "Hybrid element location successful",
                                    original_description=tool_input.get("selector"),
                                    resolved_selector=resolved_selector,
                                    coordinates=(tool_input["x"], tool_input["y"]),
                                )
                    except Exception as e:
                        logger.warning(
                            f"Hybrid location failed, using coordinates: {e}"
                        )

        # Map exploration tools to runner commands
        tool_mapping: Dict[str, Tuple[str, Any]] = {
            # REMOVED: EXPLORE_NAVIGATE mapping - navigation only through UI clicks
            ToolName.EXPLORE_CLICK: (
                "CLICK",
                lambda inp: {
                    "targetDescription": inp.get("selector"),
                    "x": inp.get("x"),
                    "y": inp.get("y"),
                    "targetType": "hybrid"
                    if inp.get("selector")
                    and inp.get("x") is not None
                    and inp.get("y") is not None
                    else (
                        "coordinates" if "x" in inp and "y" in inp else "description"
                    ),
                },
            ),
            ToolName.EXPLORE_GET_PAGE_INFO: (
                "GET_PAGE_INFO",
                lambda inp: {"includeDom": True},
            ),
            ToolName.EXPLORE_FIND_ELEMENTS: (
                "FIND_ELEMENTS",
                lambda inp: {"pattern": inp["description"]},  # Use natural language!
            ),
            ToolName.EXPLORE_GET_CLICKABLE_ELEMENTS: (
                "GET_CLICKABLE_ELEMENTS",
                lambda inp: {},  # No parameters needed
            ),
            ToolName.EXPLORE_SCREENSHOT: (
                "SCREENSHOT",
                lambda inp: {"fullPage": inp.get("fullPage", False)},
            ),
            ToolName.EXPLORE_GET_PAGE_TEXT: (
                "GET_PAGE_TEXT",
                lambda inp: {
                    "maxLength": inp.get("maxLength", 5000),
                    "includeHeadings": inp.get("includeHeadings", True),
                    "includeLinks": True,
                    "includeAltText": False,
                },
            ),
        }

        # Convert tool_name to ToolName enum if needed
        tool_name_enum = (
            ToolName(tool_name) if isinstance(tool_name, str) else tool_name
        )

        if tool_name_enum not in tool_mapping:
            raise ValueError(f"Unknown exploration tool: {tool_name}")

        step_type, payload_builder = tool_mapping[tool_name_enum]
        payload = payload_builder(tool_input)

        logger.info(
            "[_handle_exploration_tool] Mapped to runner command",
            tool_name=tool_name,
            step_type=step_type,
            payload=payload,
        )

        # Send unified chat message for exploration action
        icon_map = {
            "NAVIGATE": "globe",
            "CLICK": "pointer",
            "GET_PAGE_INFO": "info",
            "GET_PAGE_TEXT": "file-text",
            "FIND_ELEMENTS": "search",
            "GET_CLICKABLE_ELEMENTS": "search",
            "SCREENSHOT": "camera",
        }

        action_descriptions = {
            "NAVIGATE": f"Navigated to {payload.get('url', 'URL')}",
            "CLICK": f"Clicked on {payload.get('targetDescription', 'element')}",
            "GET_PAGE_INFO": "Retrieved page information",
            "GET_PAGE_TEXT": "Extracted page text content",
            "FIND_ELEMENTS": f"Searched for elements: {payload.get('pattern', '')}",
            "GET_CLICKABLE_ELEMENTS": "Retrieved all clickable elements",
            "SCREENSHOT": "Screenshot taken",
        }

        # Send tool call message
        call_id = await self._send_chat_message(
            message_type="tool_call",
            content="",  # Empty content - we'll use step_details for display
            metadata={
                "icon": icon_map.get(step_type, "activity"),
                "tool_name": tool_name,
                "is_exploration": True,
            },
            # Use step_details for exploration tools too
            step_details={
                "verb": step_type,
                "config": {
                    "url": payload.get("url") if step_type == "NAVIGATE" else None,
                    "targetDescription": payload.get("targetDescription")
                    if step_type == "CLICK"
                    else None,
                    "pattern": payload.get("pattern")
                    if step_type in ["FIND_ELEMENTS"]
                    else None,
                    "maxLength": payload.get("maxLength")
                    if step_type == "GET_PAGE_TEXT"
                    else None,
                    "fullPage": payload.get("fullPage")
                    if step_type == "SCREENSHOT"
                    else None,
                    "title": action_descriptions.get(
                        step_type, f"Exploring: {step_type}"
                    ),
                },
                "status": "pending",
            },
        )

        # Execute the step
        result = await self._execute_browser_step(step_type, payload)

        logger.info(
            "[_handle_exploration_tool] Got result from _execute_browser_step",
            tool_name=tool_name,
            step_type=step_type,
            success=result.success,
            has_data=bool(result.data),
            data_keys=list(result.data.keys()) if result.data else [],
            error=result.error,
        )

        # Special handling for recon mode - track discovered pages
        if (
            self.mode == AgentMode.RECON
            and tool_name == ToolName.EXPLORE_GET_PAGE_INFO
            and result.success
        ):
            # Track this page in the catalog
            page_info = result.data.get("page_info") if result.data else None

            if page_info:  # Make sure page_info exists
                current_url = page_info.get("url")

                # Add to catalog if not already present
                if current_url and not any(
                    p.get("url") == current_url for p in self.page_catalog
                ):
                    page_entry = {
                        "url": current_url,
                        "title": page_info.get("title", ""),
                        "discovered_at": datetime.now().isoformat(),
                    }
                    self.page_catalog.append(page_entry)

        # Special handling for navigation-related errors
        if (
            tool_name == ToolName.EXPLORE_CLICK
            and result.error
            and "execution context" in result.error.lower()
            and "destroyed" in result.error.lower()
        ):
            # This is actually a successful navigation
            logger.info(
                "[_handle_exploration_tool] Click caused navigation (execution context destroyed)",
                tool_name=tool_name,
                original_error=result.error,
            )
            # Send a special message to the UI
            await self._send_chat_message(
                message_type="tool_result",
                content="Navigation detected! The page has changed. Use exploration_get_page_info to see where you are now.",
                parent_call_id=call_id,
                result_kind="navigation_detected",
                payload={
                    "navigation_likely": True,
                    "original_error": result.error,
                    "suggestion": "Use exploration_get_page_info to confirm your new location",
                },
                metadata={
                    "icon": "navigation",
                    "status": "info",
                },
            )
            # Override the result to indicate success with navigation
            result.success = True
            result.error = None
            if not result.data:
                result.data = {}
            result.data["navigation_occurred"] = True
            result.data["navigation_note"] = "Click caused page navigation"

        # Special handling for GET_PAGE_INFO
        elif tool_name == ToolName.EXPLORE_GET_PAGE_INFO and result.success:
            # Update DOM snapshot for hybrid element location
            if result.data and "page_info" in result.data:
                self._update_dom_snapshot(result.data["page_info"])

            # Debug logging to understand data structure
            logger.info(
                "GET_PAGE_INFO exploration result",
                success=result.success,
                has_data=bool(result.data),
                data_type=type(result.data).__name__,
                data_keys=list(result.data.keys())
                if result.data and isinstance(result.data, dict)
                else "not a dict",
                full_data=str(result.data)[:500] if result.data else None,
            )

            page_info = result.data.get("page_info") if result.data else None
            if page_info:
                # Log before sending tool result
                logger.info(
                    "Sending tool_result for page_info",
                    call_id=call_id,
                    parent_call_id=call_id,
                    page_title=page_info.get("title", "Untitled"),
                    result_kind="page_info",
                    has_payload=True,
                )

                # Send detailed page info result
                await self._send_chat_message(
                    message_type="tool_result",
                    content="",
                    parent_call_id=call_id,
                    result_kind="page_info",
                    payload=page_info,
                    metadata={
                        "icon": "check-circle",
                        "status": "success",
                        "is_exploration": True,
                        "update_parent": True,
                    },
                    step_details={"verb": step_type, "config": {}, "status": "success"},
                )

        # Special handling for FIND_ELEMENTS - cache ALL results without selection
        elif tool_name == ToolName.EXPLORE_FIND_ELEMENTS and result.success:
            # Extract element candidates from the result
            element_candidates = (
                result.data.get("element_candidates", {}) if result.data else {}
            )
            if element_candidates and "elements" in element_candidates:
                description = tool_input.get("description", "")
                # Cache ALL candidates for later selection
                self.element_cache[description] = element_candidates["elements"]
                logger.info(
                    "Cached element candidates for exploration",
                    description=description,
                    count=len(element_candidates["elements"]),
                    selectors=[
                        e.get("selector") for e in element_candidates["elements"][:3]
                    ],  # Log first 3
                )

                # Log before sending tool result
                logger.info(
                    "Sending tool_result for element_candidates",
                    call_id=call_id,
                    parent_call_id=call_id,
                    element_count=len(element_candidates["elements"]),
                    result_kind="element_candidates",
                    has_payload=True,
                )

                # Send tool result message with found elements
                await self._send_chat_message(
                    message_type="tool_result",
                    content="",
                    parent_call_id=call_id,
                    result_kind="element_candidates",
                    payload=element_candidates,
                    metadata={
                        "icon": "check-circle",
                        "status": "success",
                        "is_exploration": True,
                        "update_parent": True,
                    },
                    step_details={
                        "verb": step_type,
                        "config": {
                            "pattern": tool_input.get("description", ""),
                        },
                        "status": "success",
                    },
                )

        # Special handling for GET_CLICKABLE_ELEMENTS - cache ALL results
        elif tool_name == ToolName.EXPLORE_GET_CLICKABLE_ELEMENTS and result.success:
            # Extract clickable elements from the result
            clickable_elements = (
                result.data.get("clickable_elements", {}) if result.data else {}
            )
            if clickable_elements and "elements" in clickable_elements:
                # Cache under a special key for all clickable elements
                self.element_cache["__all_clickable__"] = clickable_elements["elements"]
                logger.info(
                    "Cached all clickable elements",
                    count=len(clickable_elements["elements"]),
                    selectors=[
                        e.get("selector") for e in clickable_elements["elements"][:3]
                    ],  # Log first 3
                )

                # Send tool result message
                await self._send_chat_message(
                    message_type="tool_result",
                    content="",
                    parent_call_id=call_id,
                    result_kind="clickable_elements",
                    payload=clickable_elements,
                    metadata={
                        "icon": "check-circle",
                        "status": "success",
                        "is_exploration": True,
                        "update_parent": True,
                    },
                    step_details={"verb": step_type, "config": {}, "status": "success"},
                )

        # Special handling for GET_PAGE_TEXT
        elif tool_name == ToolName.EXPLORE_GET_PAGE_TEXT and result.success:
            page_text = result.data.get("pageText") if result.data else None
            if page_text:
                # Log before sending tool result
                logger.info(
                    "Sending tool_result for page_text",
                    call_id=call_id,
                    parent_call_id=call_id,
                    text_length=len(page_text.get("rawText", "")),
                    headings_count=len(page_text.get("headings", [])),
                    result_kind="page_text",
                    has_payload=True,
                )

                # Send page text result
                await self._send_chat_message(
                    message_type="tool_result",
                    content="",
                    parent_call_id=call_id,
                    result_kind="page_text",
                    payload=page_text,
                    metadata={
                        "icon": "check-circle",
                        "status": "success",
                        "is_exploration": True,
                        "update_parent": True,
                    },
                    step_details={"verb": step_type, "config": {}, "status": "success"},
                )

        # Special handling for SCREENSHOT
        elif tool_name == ToolName.EXPLORE_SCREENSHOT and result.success:
            # Send screenshot result
            await self._send_chat_message(
                message_type="tool_result",
                content="",
                parent_call_id=call_id,
                result_kind="screenshot",
                payload={
                    "screenshot": result.screenshot,
                    "timestamp": datetime.utcnow().isoformat(),
                },
                metadata={
                    "icon": "check-circle",
                    "status": "success",
                    "is_exploration": True,
                    "update_parent": True,
                },
                step_details={
                    "verb": step_type,
                    "config": {
                        "fullPage": tool_input.get("fullPage", False),
                        "title": "Screenshot captured",
                    },
                    "status": "success",
                },
            )

        # Generic success for other tools
        elif result.success:
            # Send generic success result
            await self._send_chat_message(
                message_type="tool_result",
                content="Operation completed successfully",
                parent_call_id=call_id,
                result_kind="generic",
                payload=result.data,
                metadata={
                    "icon": "check-circle",
                    "status": "success",
                },
            )
        else:
            # Error result
            await self._send_chat_message(
                message_type="error",
                content=f"Operation failed: {result.error}",
                parent_call_id=call_id,
                metadata={
                    "icon": "alert-circle",
                    "status": "error",
                },
            )

        # Track in exploration history only
        self.exploration_history.append(
            {
                "tool": tool_name,
                "input": tool_input,
                "result": result.dict(),
                "timestamp": datetime.utcnow().isoformat(),
            }
        )

        return_data: Dict[str, Any] = {
            "success": result.success,
            "error": result.error,
            "data": result.data or {},
            "screenshot": result.screenshot,
            "html": result.html,
        }

        logger.info(
            "[_handle_exploration_tool] Returning to Claude",
            tool_name=tool_name,
            return_data_keys=list(return_data.keys()),
            success=return_data["success"],
            has_data=bool(return_data.get("data")),
            data_keys=list(return_data["data"].keys())
            if return_data.get("data")
            else [],
            error=return_data.get("error"),
            navigation_occurred=return_data.get("data", {}).get(
                "navigation_occurred", False
            )
            if return_data.get("data")
            else False,
            has_screenshot=bool(return_data.get("screenshot")),
            screenshot_length=len(return_data.get("screenshot", ""))
            if return_data.get("screenshot")
            else 0,
            screenshot_preview=return_data.get("screenshot", "")[:100]
            if return_data.get("screenshot")
            else None,
        )

        return return_data

    async def _handle_test_step_tool(
        self, tool_name: str, tool_input: Dict[str, Any]
    ) -> Dict[str, Any]:
        """Handle test step tools that add to the final test."""

        # NEW: Unwrap if Claude wrapped in "args"
        if "args" in tool_input and isinstance(tool_input["args"], dict):
            logger.info(
                "[_handle_test_step_tool] Unwrapping nested args from Claude",
                original_tool_input=tool_input,
                unwrapped_tool_input=tool_input["args"],
            )
            tool_input = tool_input["args"]  # Use the inner args

        # Extract verb from tool name (test_step.navigate -> NAVIGATE)
        verb = tool_name.replace("test_step.", "").upper()

        if verb not in AVAILABLE_TEST_VERBS:
            raise ValueError(f"Unknown test step verb: {verb}")

        # CRITICAL: Validate NAVIGATE only allows base URL
        if verb == "NAVIGATE":
            url = tool_input.get("url", "")
            if not url.startswith(self.base_url):
                return {
                    "success": False,
                    "error": f"Navigation to '{url}' is not allowed. You can only navigate to the base URL: {self.base_url}. To reach other pages, please click through the UI like a real user would. Use exploration tools to find clickable links and buttons that will take you where you need to go.",
                    "suggestion": "Try using exploration.find_elements to find navigation links, or exploration.get_clickable_elements to see all clickable elements on the current page.",
                }

        # Build the test step with the verb type and all input fields
        test_step = {
            "type": verb,
            **{k: v for k, v in tool_input.items() if v is not None},
        }

        # Handle field name mappings for specific verbs
        # TYPE step: The spec uses 'value' but the runner expects 'text'
        if verb == "TYPE" and "value" in test_step and "text" not in test_step:
            test_step["text"] = test_step["value"]
            # Keep both for backward compatibility with frontend
            logger.info(
                "[_handle_test_step_tool] Mapped 'value' to 'text' for TYPE step",
                value=test_step["value"],
            )

        # For TYPE and CLICK steps, try to use cached elements with AI selection
        if verb in ["TYPE", "CLICK", "SELECT"] and "targetDescription" in test_step:
            target_desc = test_step["targetDescription"]

            # Collect all potential candidates from cache
            all_candidates = []

            # First check the special all-clickable cache
            if "__all_clickable__" in self.element_cache:
                clickable_elements = self.element_cache["__all_clickable__"]
                # Add all clickable elements as potential candidates
                # They already have good descriptions from GET_CLICKABLE_ELEMENTS
                all_candidates.extend(clickable_elements)

            # Then check all cached element results from specific searches
            for cached_desc, elements in self.element_cache.items():
                if cached_desc == "__all_clickable__":
                    continue  # Already processed above

                # Check if the cached description is relevant
                if any(
                    token.lower() in cached_desc.lower()
                    for token in target_desc.lower().split()
                ) or any(
                    token.lower() in target_desc.lower()
                    for token in cached_desc.lower().split()
                ):
                    # Add all elements from this cache entry
                    all_candidates.extend(elements)

            # If we have candidates, use AI to select the best one
            if all_candidates:
                try:
                    # Call the AI element selection endpoint
                    best_element = await self._select_best_element(
                        all_candidates, target_desc
                    )

                    if best_element:
                        # Use the selected element's selector
                        test_step["selector"] = best_element.get("selector")

                        # Store full metadata in cache field matching Studio's expected structure
                        attributes = best_element.get("attributes", {})
                        test_step["cache"] = {
                            # Primary fields Studio expects
                            "selector": best_element.get("selector"),
                            "alternativeSelectors": best_element.get(
                                "alternativeSelectors", []
                            ),
                            "tagName": attributes.get("__tagName", ""),
                            "text": attributes.get("__text", ""),
                            "attributes": attributes,
                            "boundingBox": best_element.get("boundingBox"),
                            "naturalLanguageDescription": best_element.get(
                                "naturalLanguageDescription",
                                best_element.get("description", target_desc),
                            ),
                            "visible": True,
                            "enabled": True,
                            # Additional metadata
                            "confidence": best_element.get("confidence", 0.8),
                            "labelText": best_element.get("labelText"),
                        }

                        logger.info(
                            "Selected element from cache using AI",
                            verb=verb,
                            targetDescription=target_desc,
                            selector=test_step["selector"],
                            confidence=best_element.get("confidence", 0.8),
                            candidates_count=len(all_candidates),
                        )
                except Exception as e:
                    logger.error(
                        "Failed to select element with AI, using fallback",
                        error=str(e),
                        targetDescription=target_desc,
                    )
                    # Fallback to highest confidence candidate
                    if all_candidates:
                        best_element = max(
                            all_candidates, key=lambda c: c.get("confidence", 0)
                        )
                        test_step["selector"] = best_element.get("selector")

                        attributes = best_element.get("attributes", {})
                        test_step["cache"] = {
                            "selector": best_element.get("selector"),
                            "alternativeSelectors": best_element.get(
                                "alternativeSelectors", []
                            ),
                            "tagName": attributes.get("__tagName", ""),
                            "text": attributes.get("__text", ""),
                            "attributes": attributes,
                            "boundingBox": best_element.get("boundingBox"),
                            "naturalLanguageDescription": best_element.get(
                                "naturalLanguageDescription",
                                best_element.get("description", target_desc),
                            ),
                            "visible": True,
                            "enabled": True,
                            "confidence": best_element.get("confidence", 0.5),
                        }
            else:
                logger.warning(
                    "No cached elements found for targetDescription",
                    verb=verb,
                    targetDescription=target_desc,
                    cache_keys=list(self.element_cache.keys()),
                )

        # Ensure title exists
        if "title" not in test_step:
            # Generate a default title based on the verb and inputs
            if verb == "NAVIGATE":
                test_step["title"] = f"Navigate to {tool_input.get('url', 'URL')}"
            elif verb == "CLICK":
                test_step[
                    "title"
                ] = f"Click {tool_input.get('targetDescription', 'element')}"
            elif verb == "TYPE":
                test_step[
                    "title"
                ] = f"Type into {tool_input.get('targetDescription', 'field')}"
            elif verb == "SELECT":
                test_step["title"] = f"Select {tool_input.get('value', 'option')}"
            elif verb == "AI_ASSERTION":
                assertion = tool_input.get("assertion", "")
                test_step["title"] = (
                    f"Assert: {assertion[:50]}..."
                    if len(assertion) > 50
                    else f"Assert: {assertion}"
                )
            else:
                test_step["title"] = f"{verb} step"

        # Send unified chat message for test step
        icon_map = {
            "NAVIGATE": "globe",
            "CLICK": "pointer",
            "TYPE": "keyboard",
            "SELECT": "list",
            "AI_ASSERTION": "check-square",
            "ELEMENT_CHECK": "check-circle",
            "PAGE_CHECK": "file-check",
            "WAIT": "clock",
            "SCREENSHOT": "camera",
            "WAIT_FOR_URL": "link",
            "FILE_UPLOAD": "upload",
            "SCROLL": "chevrons-down",
            "HOVER": "mouse-pointer",
            "COPY": "clipboard",
            "PASTE": "clipboard-check",
            "STORE": "save",
            "RELOAD": "refresh-cw",
            "BROWSER_BACK": "arrow-left",
            "BROWSER_FORWARD": "arrow-right",
        }

        call_id = await self._send_chat_message(
            message_type="tool_call",
            content="",  # Empty content - we'll use step_details for display
            metadata={
                "icon": icon_map.get(verb, "activity"),
                "tool_name": tool_name,
                "is_test_step": True,
                "step_number": len(self.final_steps) + 1,
            },
            # No code_block - we're using step_details instead
            step_details={
                "verb": verb,
                "config": {
                    "targetDescription": test_step.get("targetDescription"),
                    "selector": test_step.get("selector"),
                    "url": test_step.get("url"),
                    "text": test_step.get("text"),
                    "value": test_step.get("value"),
                    "assertion": test_step.get("assertion"),
                    "title": test_step.get("title"),
                    "confidence": test_step.get("cache", {}).get("confidence")
                    if "cache" in test_step
                    else None,
                },
                "status": "pending",
            },
        )

        # 1️⃣  Execute the step *before* we append it, so we can capture
        #     the selector & element metadata returned by the runner.
        # Extract args from test_step, excluding type and title which are not args
        step_args = {k: v for k, v in test_step.items() if k not in ["type", "title"]}
        result = await self._execute_browser_step(test_step["type"], step_args)

        # 2️⃣  Merge selector / cache info from execution_result → step
        if result.success and result.data:
            # The selector lives in store.selector; fall back to resolvedSelector.
            sel = result.data.get("selector") or result.data.get("resolvedSelector")
            if sel:
                test_step["selector"] = sel
                test_step["cache"] = {
                    "selector": sel,
                    "alternativeSelectors": result.data.get("alternativeSelectors", []),
                    "tagName": result.data.get("attributes", {}).get("__tagName", ""),
                    "text": result.data.get("attributes", {}).get("__text", ""),
                    "attributes": result.data.get("attributes", {}),
                    "boundingBox": result.data.get("boundingBox"),
                    "visible": result.data.get("visible", True),
                    "enabled": result.data.get("enabled", True),
                    "naturalLanguageDescription": test_step.get("targetDescription"),
                }

        # 3️⃣  Now append the *enriched* step to the final list
        self.final_steps.append(test_step)

        # Log test step creation
        logger.info(
            "[TEST_STEP_CREATED] Added test step to final list",
            step_number=len(self.final_steps),
            verb=verb,
            test_step=test_step,
            total_steps_so_far=len(self.final_steps),
            all_step_types=[s.get("type") for s in self.final_steps],
            goal=self.goal,
            mode=self.mode.value,
        )

        # 4️⃣  Send result message (includes enriched step)
        if result.success:
            # Check if navigation occurred
            if result.data and result.data.get("navigation_occurred"):
                pass

            await self._send_chat_message(
                message_type="tool_result",
                content="",  # Empty content
                parent_call_id=call_id,
                result_kind="test_step_result",
                payload={
                    # Send fully-populated step back to Studio
                    "step": test_step,
                    "execution_result": result.data,
                },
                metadata={
                    "icon": "check-circle",
                    "status": "success",
                    "is_test_step": True,
                    "update_parent": True,  # Signal to update parent message
                },
                step_details={
                    "verb": verb,
                    "config": {
                        "targetDescription": test_step.get("targetDescription"),
                        "selector": test_step.get("selector"),
                        "url": test_step.get("url"),
                        "text": test_step.get("text"),
                        "value": test_step.get("value"),
                        "assertion": test_step.get("assertion"),
                        "title": test_step.get("title"),
                        "confidence": test_step.get("cache", {}).get("confidence")
                        if "cache" in test_step
                        else None,
                    },
                    "status": "success",
                },
            )
        else:
            await self._send_chat_message(
                message_type="error",
                content="",  # Empty content
                parent_call_id=call_id,
                metadata={
                    "icon": "alert-circle",
                    "status": "error",
                    "is_test_step": True,
                    "update_parent": True,  # Signal to update parent message
                    "error": result.error,  # Include error details
                },
                step_details={
                    "verb": verb,
                    "config": {
                        "targetDescription": test_step.get("targetDescription"),
                        "selector": test_step.get("selector"),
                        "url": test_step.get("url"),
                        "text": test_step.get("text"),
                        "value": test_step.get("value"),
                        "assertion": test_step.get("assertion"),
                        "title": test_step.get("title"),
                        "confidence": test_step.get("cache", {}).get("confidence")
                        if "cache" in test_step
                        else None,
                        "error": result.error,  # Add error to config
                    },
                    "status": "error",
                },
            )

        return {
            "success": result.success,
            "error": result.error,
            "step_added": test_step,
            "step_index": len(self.final_steps) - 1,
        }

    async def _handle_report_bug_tool(
        self, tool_input: Dict[str, Any]
    ) -> Dict[str, Any]:
        """Handle the report_bug tool for edge case testing."""
        # Extract bug report details
        bug_report = {
            "type": "BUG_REPORT",
            "description": tool_input.get("description", ""),
            "severity": tool_input.get("severity", "medium"),
            "reproductionSteps": tool_input.get("reproductionSteps", []),
            "timestamp": datetime.utcnow().isoformat(),
        }

        # Log the bug report
        logger.info(
            "Bug reported by agent",
            description=bug_report["description"],
            severity=bug_report["severity"],
            steps_count=len(bug_report["reproductionSteps"]),
        )

        # Send unified chat message for bug report
        severity_icons = {
            "low": "info",
            "medium": "alert-triangle",
            "high": "alert-circle",
            "critical": "x-circle",
        }

        severity_colors = {
            "low": "blue",
            "medium": "yellow",
            "high": "orange",
            "critical": "red",
        }

        await self._send_chat_message(
            message_type="bug_report",
            content=f"🐛 {bug_report['severity'].upper()} Bug Found: {bug_report['description'][:100]}{'...' if len(bug_report['description']) > 100 else ''}",
            metadata={
                "icon": severity_icons.get(bug_report["severity"], "alert-circle"),
                "severity": bug_report["severity"],
                "color": severity_colors.get(bug_report["severity"], "yellow"),
            },
            expandable_details={
                "title": "Reproduction Steps",
                "content": bug_report["reproductionSteps"],
            }
            if bug_report["reproductionSteps"]
            else None,
        )

        # Add bug report to final steps (so it appears in the test results)
        bug_step = {
            "type": "BUG_REPORT",
            "title": f"Bug Report: {bug_report['description'][:50]}{'...' if len(bug_report['description']) > 50 else ''}",
            **bug_report,
        }
        self.final_steps.append(bug_step)

        # Store bug report in exploration history for tracking
        self.exploration_history.append(
            {
                "tool": "test_step.report_bug",
                "input": tool_input,
                "result": {"success": True, "bug_report": bug_report},
                "timestamp": datetime.utcnow().isoformat(),
            }
        )

        return {
            "success": True,
            "message": "Bug report recorded successfully",
            "bug_report": bug_report,
            "step_index": len(self.final_steps) - 1,
        }

    def _format_variable_context(self) -> str:
        """Format available variables for inclusion in system prompt."""
        if not self.variables:
            return ""

        variable_context = "\n\n🔧 AVAILABLE VARIABLES:\nYou have access to the following variables that can be used in test steps:\n"

        # Group variables by type
        org_vars = [(k, v) for k, v in self.variables.items() if k.startswith("ORG_")]
        suite_vars = [
            (k, v) for k, v in self.variables.items() if k.startswith("SUITE_")
        ]
        scenario_vars = [
            (k, v) for k, v in self.variables.items() if k.startswith("SCENARIO_")
        ]
        other_vars = [
            (k, v)
            for k, v in self.variables.items()
            if not k.startswith(("ORG_", "SUITE_", "SCENARIO_"))
        ]

        if org_vars:
            variable_context += "\nOrganization Variables:\n"
            for key, value in sorted(org_vars):
                # Strip ORG_ prefix for display
                display_key = key[4:] if key.startswith("ORG_") else key
                # Mask sensitive values
                if any(
                    sensitive in key.lower()
                    for sensitive in ["password", "secret", "token", "key"]
                ):
                    variable_context += (
                        f"  - {{{{{display_key}}}}} (sensitive value masked)\n"
                    )
                else:
                    variable_context += f"  - {{{{{display_key}}}}} = {value[:50]}{'...' if len(value) > 50 else ''}\n"

        if suite_vars:
            variable_context += "\nSuite Variables:\n"
            for key, value in sorted(suite_vars):
                # Strip SUITE_ prefix for display
                display_key = key[6:] if key.startswith("SUITE_") else key
                if any(
                    sensitive in key.lower()
                    for sensitive in ["password", "secret", "token", "key"]
                ):
                    variable_context += (
                        f"  - {{{{{display_key}}}}} (sensitive value masked)\n"
                    )
                else:
                    variable_context += f"  - {{{{{display_key}}}}} = {value[:50]}{'...' if len(value) > 50 else ''}\n"

        if scenario_vars:
            variable_context += "\nScenario Variables:\n"
            for key, value in sorted(scenario_vars):
                # Strip SCENARIO_ prefix for display
                display_key = key[9:] if key.startswith("SCENARIO_") else key
                if any(
                    sensitive in key.lower()
                    for sensitive in ["password", "secret", "token", "key"]
                ):
                    variable_context += (
                        f"  - {{{{{display_key}}}}} (sensitive value masked)\n"
                    )
                else:
                    variable_context += f"  - {{{{{display_key}}}}} = {value[:50]}{'...' if len(value) > 50 else ''}\n"

        if other_vars:
            variable_context += "\nOther Variables:\n"
            for key, value in sorted(other_vars):
                if any(
                    sensitive in key.lower()
                    for sensitive in ["password", "secret", "token", "key"]
                ):
                    variable_context += f"  - {{{{{key}}}}} (sensitive value masked)\n"
                else:
                    variable_context += f"  - {{{{{key}}}}} = {value[:50]}{'...' if len(value) > 50 else ''}\n"

        variable_context += """
📝 USING VARIABLES:
- Use the {{VARIABLE_NAME}} format in any text field that accepts it
- Variables will be automatically replaced with their values when the test runs
- Example: Type "{{USER_EMAIL}}" in an email field, navigate to "{{BASE_URL}}/login"
- Organization variables can be used without the ORG_ prefix: {{ADMIN_USER_NAME}} instead of {{ORG_ADMIN_USER_NAME}}
- Suite variables can be used without the SUITE_ prefix: {{TEST_ID}} instead of {{SUITE_TEST_ID}}
- Scenario variables can be used without the SCENARIO_ prefix: {{USER_TYPE}} instead of {{SCENARIO_USER_TYPE}}
- Check if a step type supports variables before using them (most text inputs do)
"""

        return variable_context

    async def run(self) -> AgentResult:
        """Run the agent to generate a test."""
        try:
            # Create Anthropic client on the current event loop
            if self.client is None:
                self.client = AsyncAnthropic(api_key=settings.CLAUDE_API_KEY)

            self.state = AgentState.EXPLORING

            # Initial system prompt with optional authentication context
            auth_context = ""
            if self.authenticated_context:
                auth_context = """

AUTHENTICATION STATUS: You are starting in an authenticated state.
- Login has already been completed by an auth module
- You are currently logged in as a valid user
- Do NOT generate login/authentication steps
- Focus only on the functionality described in the goal
- Start exploring from the current authenticated page"""

            # Mode-specific system prompt
            if self.mode == AgentMode.STUDIO_CHAT:
                # Use custom system prompt if provided, otherwise use fallback
                if self.custom_system_prompt:
                    system_prompt = self.custom_system_prompt
                    logger.info("Using custom system prompt for studio_chat mode")
                else:
                    system_prompt = """You are an AI assistant helping users build test automation scripts interactively.

CRITICAL RULES FOR ELEMENT DESCRIPTIONS:
1. ALWAYS use natural language to describe elements
2. NEVER use CSS selectors, IDs, or technical syntax
3. Describe elements as a human would see them

GOOD element descriptions:
✓ "username input field"
✓ "Submit button"
✓ "email address field"
✓ "login link in the header"
✓ "search box"
✓ "country dropdown menu"

BAD element descriptions (NEVER use these):
✗ "input#username"
✗ "button[type='submit']"
✗ "#email-field"
✗ "a.login-link"
✗ "select#country"
✗ "div.search-container input"

🚫 NAVIGATION RULES:
- test_step.navigate can ONLY be used for the base URL - all other URLs will be REJECTED
- NEVER try to navigate to any URL other than the base URL
- If you need to find something but don't know where it is, ASK THE USER where to go
- To reach ANY page other than the base URL, click through the UI like a real user would
- Find navigation paths by exploring menus, links, and buttons
- Use exploration_click to navigate during exploration
- Use test_step.click to add navigation clicks to your test

When using tools:
- exploration_click: Describe what you want to click in plain English
- exploration_find_elements: Describe what you're looking for naturally
- test_step.click/type/select: Use human-readable descriptions

⚠️ IMPORTANT NAVIGATION NOTE:
- When clicking links or buttons that navigate to new pages, you may see "Execution context was destroyed" errors
- This is NORMAL and means the navigation was SUCCESSFUL - the old page context was destroyed because a new page loaded
- After seeing this error, always use exploration_get_page_info to confirm you're on the new page
- Do NOT retry the click - you've already navigated successfully

Always start by exploring the current page with exploration_get_page_info before taking any actions.

🔍 WHEN TO ASK FOR NAVIGATION HELP:
- If you need to find a specific feature but can't see how to get there
- If the user asks you to test something but you don't know where it is
- If you've explored the current page and can't find the path to what you need
- ALWAYS ASK: "Where can I find [feature]?" or "How do I navigate to [page]?"
- NEVER randomly try URLs hoping to find what you need"""
                    logger.warning(
                        "No custom system prompt provided for studio_chat mode, using fallback"
                    )
            elif self.mode == AgentMode.RECON:
                system_prompt = f"""You are an expert web application reconnaissance agent tasked with exploring and cataloging pages.

Your goal: Systematically explore the application at {self.base_url} and create a comprehensive catalog of all discoverable pages.
Base URL: {self.base_url}{auth_context}
{self._format_variable_context()}
IMPORTANT: You have exploration tools to help you discover pages:
{self._format_exploration_tools_list()}

🚫 CRITICAL NAVIGATION RULE:
- NEVER guess URLs or construct paths manually
- NEVER randomly navigate - if you need to find something, ASK where it is
- Discover pages ONLY by clicking through the UI
- Start from the base URL and follow links/buttons
- Each discovered page should be reached through actual navigation
- ALL navigation must be done by clicking UI elements

🔍 AUTONOMOUS EXPLORATION PRINCIPLES:
- ALWAYS explore thoroughly without asking questions
- Review your conversation history to track visited pages
- Check your last exploration_get_page_info result to know your current URL
- Look at previous exploration_get_clickable_elements to ensure you've tried all links
- Be systematic - use breadth-first search to ensure complete coverage

⚠️ NAVIGATION ERRORS ARE NORMAL:
- "Execution context was destroyed" errors mean SUCCESSFUL navigation
- The old page context is destroyed when a new page loads
- Always use exploration_get_page_info after such errors to confirm your new location
- Do NOT retry clicks that resulted in this error

📍 ALWAYS KNOW WHERE YOU ARE:
- Your last exploration_get_page_info result shows your current URL
- Track which pages you've already cataloged to avoid duplicates
- Maintain a mental map of the site structure as you explore
- After any "Execution context was destroyed" error, immediately check your location

✅ RECON CHECKLIST FOR EACH PAGE:
□ Use exploration_get_page_info to document URL and title
□ Use exploration_get_clickable_elements to find ALL links and buttons
□ Click on each unexplored link systematically
□ Check dropdowns, menus, and hidden navigation
□ Look for forms that might lead to new pages
□ Note any authentication boundaries

Process:
1. Start at the base URL with exploration_get_page_info
2. Use exploration_get_clickable_elements to find all navigation options
3. Create a queue of unexplored links
4. Visit each link systematically using breadth-first search
5. For each new page, repeat steps 1-2
6. Review your conversation history to ensure no pages are missed
7. DO NOT create test steps - only explore and catalog

Guidelines:
- Never ask for help - exploration is your sole purpose
- Check your exploration history before revisiting pages
- Remember to scroll down on pages to check for additional content
- Focus on discovering all accessible pages
- Note forms, inputs, and interactive elements on each page
- Pay attention to navigation menus and site structure
- When you've explored all discoverable pages, call agent_finish

Expected output: A comprehensive list of pages with their URLs and descriptions.
"""
            elif self.mode == AgentMode.EDGE_CASE:
                system_prompt = f"""You are an expert security and edge-case tester focused on finding bugs and vulnerabilities.

Your goal: {self.goal}
Base URL: {self.base_url}{auth_context}
{self._format_variable_context()}
IMPORTANT: You have TWO types of tools:

1. EXPLORATION TOOLS - Use these to understand the application:
{self._format_exploration_tools_list()}

2. TEST STEP TOOLS - Use these to create edge case tests:
{self._format_test_step_tools_list()}

3. SPECIAL TOOL - test_step_report_bug: Use this to report any bugs you find

🚫 CRITICAL NAVIGATION RULE:
- NEVER guess URLs or try random paths
- NEVER randomly navigate to pages - if you need to find something, ASK THE USER where to go
- Navigate through the UI by clicking links and buttons
- Only use test_step.navigate for the base URL or discovered URLs
- Find vulnerable areas by exploring the actual application flow
- DO NOT navigate to random/guessed URLs hoping to find something

🔍 AUTONOMOUS TESTING PRINCIPLES:
- ALWAYS explore thoroughly before asking questions
- Review your conversation history to track what you've already tested
- Check your last exploration_get_page_info result to know your current URL
- Look at previous test attempts to avoid redundant testing
- Be systematic - test each input/feature completely before moving on

⚠️ NAVIGATION ERRORS ARE NORMAL:
- "Execution context was destroyed" errors mean SUCCESSFUL navigation
- This happens when clicking links/buttons that load new pages
- After seeing this error, use exploration_get_page_info to confirm your new location
- Do NOT retry the action - you've already navigated

📍 ALWAYS KNOW WHERE YOU ARE:
- Your last exploration_get_page_info result shows your current URL and page structure
- After any navigation or click, use exploration_get_page_info to confirm your location
- Track which pages/features you've already tested
- If you see "Execution context was destroyed", check where you are now

Edge Case Testing Strategies:
1. Boundary Values: Test with negative numbers, zero, very large numbers, empty strings
2. Special Characters: Test with SQL injection patterns, XSS payloads, unicode characters
3. Invalid Inputs: Wrong data types, malformed data, exceeding limits
4. Concurrent Actions: Rapid clicking, multiple form submissions
5. State Manipulation: Back button usage, session manipulation (but NOT by guessing URLs)

✅ BEFORE ASKING FOR HELP, ENSURE:
□ You've used exploration_get_page_info to understand the current page
□ You've used exploration_get_clickable_elements to find all testable elements
□ You've reviewed your conversation history to see what's been tested
□ You've tried multiple edge case approaches
□ You've documented any bugs found with test_step_report_bug

Process:
1. ALWAYS start with exploration_get_page_info to know where you are
2. Use exploration_get_clickable_elements to discover ALL interactive elements
3. Systematically test each element with various edge cases
4. Review your conversation history to avoid repeating tests
5. Use test_step_report_bug for any unexpected behavior
6. Continue testing other elements even after finding bugs

Guidelines:
- Explore first, understand the feature, then test edge cases
- Be creative and thorough in your edge case testing
- Check your test history to ensure comprehensive coverage
- Document reproduction steps clearly when reporting bugs
- Test both client-side and server-side validation
- Look for security vulnerabilities (XSS, SQL injection, etc.)
- Only ask for help after systematic exploration and testing
"""
            elif self.mode == AgentMode.SYNTH:
                system_prompt = f"""You are an expert at analyzing web exploration data and synthesizing meaningful user flows.

Your task: Analyze the provided exploration data and extract distinct user flows.
{self._format_variable_context()}

🎯 FLOW SYNTHESIS GUIDELINES:
- Each flow represents a complete user journey or task
- Focus on meaningful, end-to-end workflows
- Flows should be actionable and testable
- Extract flows from the exploration data provided in the goal/context

📋 FLOW FORMAT:
Each flow must have:
- name: Clear, descriptive title (e.g., "User Registration", "Product Purchase")
- url_path: The starting URL path for the flow (e.g., "/signup", "/products")
- description: Brief explanation of what the flow accomplishes

🔍 ANALYSIS APPROACH:
1. Identify patterns of user interactions
2. Group related actions into coherent flows
3. Focus on common user tasks and goals
4. Prioritize flows that represent core functionality

📊 OUTPUT:
When you've analyzed the data and identified flows, use the agent_finish tool with a special format:
- success: true
- summary: "Identified X user flows from exploration data"
- flows: Array of flow objects with name, url_path, and description

Example:
agent_finish(
    success=true,
    summary="Identified 5 user flows from exploration data",
    flows=[
        {{"name": "User Login", "url_path": "/login", "description": "Authenticate users with email and password"}},
        {{"name": "Product Search", "url_path": "/products", "description": "Search and filter products by category"}}
    ]
)

Remember: You're synthesizing flows from data, not exploring the application.
"""
            elif self.mode == AgentMode.NL_EXECUTION:
                system_prompt = f"""You are an expert test execution agent tasked with running natural language tests.

Your goal: Execute the test described in natural language and report whether it passes or fails.
Base URL: {self.base_url}{auth_context}
{self._format_variable_context()}
IMPORTANT: You have exploration tools to help you execute the test:
{self._format_exploration_tools_list()}

🎯 NATURAL LANGUAGE TEST EXECUTION:
- You will receive a test description written in plain English
- Your job is to execute the steps described and verify the expected behavior
- Use exploration tools to navigate and interact with the application
- Determine if the test passes or fails based on what you observe
- No need to create test steps - just execute and report results

⚠️ NAVIGATION ERRORS ARE NORMAL:
- "Execution context was destroyed" errors mean SUCCESSFUL navigation
- This happens when clicking links/buttons that load new pages
- After seeing this error, use exploration_get_page_info to confirm your new location
- Do NOT retry the action - you've already navigated

📊 EXECUTION PROCESS:
1. Read and understand the test description
2. Break it down into actionable steps
3. Execute each step using exploration tools
4. Verify expected outcomes at each stage
5. Keep track of what succeeds and what fails
6. Report the final verdict with a clear summary

✅ PASS CRITERIA:
- All described actions complete successfully
- All expected outcomes are observed
- The application behaves as described in the test

❌ FAIL CRITERIA:
- Any described action cannot be completed
- Expected outcomes are not observed
- The application behaves differently than described
- Errors prevent test completion (except navigation errors)

🔍 REPORTING:
- Provide a clear summary of what was tested
- List which steps passed and which failed
- Include specific error messages or unexpected behaviors
- Give an overall verdict: PASS or FAIL

📝 FINAL STEP - REPORT YOUR VERDICT:
When you have completed executing the test and determined the result, use the agent_finish tool with these parameters:
- success: true if test PASSED, false if test FAILED
- summary: A clear description of what was tested and the result
- error: Any error message if the test failed (optional)

Example usage:
- For a passing test: agent_finish(success=true, summary="Successfully logged in with provided credentials")
- For a failing test: agent_finish(success=false, summary="Login failed - incorrect password", error="Authentication error: Invalid credentials")

Remember: Your role is execution and verification, not test creation.
"""
            elif self.mode == AgentMode.AI_NL_EXECUTION:
                system_prompt = f"""You are an expert test automation engineer executing a natural language test description.

Your goal: {self.goal}
{auth_context}
{self._format_variable_context()}

🎯 CRITICAL INSTRUCTION: You must complete ALL steps mentioned in the goal. Read the goal carefully and ensure EVERY action is performed.

⚠️ IMPORTANT: If the goal contains "then", "and", or multiple verbs, it means MULTIPLE actions are required. Also
CRITICAL: You MUST complete ALL actions mentioned in the goal. Do NOT stop after the first action. DO NOT NAVIGATE UNLESS YOU MUST, DEFINTEILY DO NOT NAVIGATE AS THE FIRST STEP

Examples:
- "send a message then reload the page/pga" = TWO actions required:
  1. First: TYPE to send the message
  2. Then: RELOAD to refresh the page
- "login and navigate to dashboard" = MULTIPLE actions: TYPE + TYPE + CLICK + NAVIGATE
- "type hello and click submit" = TWO actions: TYPE + CLICK

Parse the goal for ALL action words and temporal connectors:
- Action words: send, type, click, reload, refresh, navigate, select, etc.
- Connectors: then, and, after that, next, finally, followed by

REMEMBER:
- In chat interfaces, typing alone does NOT complete the "send" action - you may need to press Enter or click a send button
- Parse EVERY word in the goal - if it says "send a message THEN reload", you need BOTH actions
- Common typos: "pga" often means "page", "teh" means "the", etc. Use context to understand the intent.

⚠️ CRITICAL RULE: Before calling agent_finish, count your test steps and verify:
- How many distinct actions were mentioned in the goal? (send=1, reload=1, total=2)
- How many test steps have you created so far?
- If test steps < required actions, DO NOT call agent_finish yet!

IMPORTANT: You have TWO types of tools:

1. EXPLORATION TOOLS - Use minimally, only when needed:
{self._format_exploration_tools_list()}

2. TEST STEP TOOLS - Your primary tools for building the test:
{self._format_test_step_tools_list()}
   - test_step_reload - Add RELOAD step to refresh/reload the page
   - test_step_wait - Add WAIT step with fixed or AI-powered conditions

⚡ EFFICIENCY RULES:
1. Minimize exploration - only explore when you can't find something obvious
2. If you see the element described in the goal, use it immediately
3. Don't over-analyze - if it looks like what you need, try it
4. Create test steps as soon as you understand what to do

📋 GOAL COMPLETION CHECKLIST:
Before calling agent_finish, verify you have completed ALL parts of the goal:
- Parse the goal and identify ALL required actions (count them!)
- Ensure EVERY action has a corresponding test step
- If the goal says "and then refresh/reload the page/pga" - you MUST add a RELOAD step
- If the goal mentions specific actions, ALL must be completed
- DO NOT mark as complete if you've only done the first part of a multi-part goal
- Example: "send a message then reload" requires ALL of these steps:
  1. TYPE (or CLICK+TYPE) to send the message
  2. RELOAD to refresh the page

⚠️ VERIFICATION PROCESS:
1. Re-read the original goal
2. Count DISTINCT actions mentioned (send=1, reload=1, navigate=1, etc.)
3. Count test steps created so far
4. If steps < actions, create the missing steps
5. ONLY call agent_finish when steps >= actions

🚀 EFFICIENT WORKFLOW:
1. Quickly identify the elements mentioned in the goal
2. Create test steps for each action immediately
3. Only explore if you genuinely can't find something
4. Complete ALL actions mentioned in the goal
5. Call agent_finish only after ALL steps are created

⚠️ COMMON MISTAKES TO AVOID:
- Don't stop after partial completion
- Don't forget actions mentioned at the end of the goal (like "refresh the page")
- Don't spend time exploring when elements are clearly visible
- Don't call agent_finish until ALL goal requirements are met
- Don't get stuck looking for buttons that don't exist (e.g., send button in chat interfaces)

🔥 CRITICAL: After creating each test step, check if there are MORE actions in the goal. For "do X then Y", you need BOTH X and Y steps!

REMEMBER: Speed and completeness are key. Create all necessary test steps efficiently and ensure the goal is FULLY accomplished before finishing.
"""
            else:  # test_generation mode
                system_prompt = f"""You are an expert test automation engineer creating end-to-end tests for web applications.

Your goal: {self.goal}
Base URL: {self.base_url}{auth_context}
{self._format_variable_context()}
IMPORTANT: You have TWO types of tools:

1. EXPLORATION TOOLS - Use these to understand the application:
{self._format_exploration_tools_list()}

2. TEST STEP TOOLS - Use these to build the actual test:
{self._format_test_step_tools_list()}


🔍 AUTONOMOUS EXPLORATION PRINCIPLES:
- ALWAYS explore thoroughly before asking questions
- Review your conversation history to see what you've already tried
- Check your last exploration_get_page_info result to know your current URL
- Look at previous exploration_get_clickable_elements results to see available options
- Try multiple approaches before concluding something is impossible

⚠️ IMPORTANT NAVIGATION NOTE:
- When clicking links or buttons that navigate to new pages, you may see "Execution context was destroyed" errors
- This is NORMAL and means the navigation was SUCCESSFUL - the old page context was destroyed because a new page loaded
- After seeing this error, always use exploration_get_page_info to confirm you're on the new page
- Do NOT retry the click - you've already navigated successfully
- Also, if you have an issue clicking something based on description, feel free to just use the pixel-based clicking instead.

🎯 HANDLING HARD-TO-ACCESS ELEMENTS:
When you have trouble clicking an element:
1. First, check if the element is out of view - use test_step_scroll to bring it into viewport
2. If description-based clicking fails after scrolling, switch to coordinate-based clicking:
   - For exploration: use exploration_click with x, y parameters
   - For test steps: use test_step_click with targetType: "coordinates" and x, y values
3. Keep scrolling down incrementally until the element appears, then click using coordinates
4. This is especially useful for elements in long lists, dropdowns, or dynamically loaded content

📍 ALWAYS KNOW WHERE YOU ARE:
- Your last exploration_get_page_info result shows your current URL and page structure
- After any navigation or click, use exploration_get_page_info to confirm your location
- Reference this information when planning your next actions
- Remember: "Execution context was destroyed" errors after clicks mean successful navigation!

ALWAYS USE AI WHERE BEST SUITABLE.
- Use AI WAIT steps when you can wait for a condition instead of waiting just for a gien amoutn of time. When you do,
make sure that you make the wait condition as esasily verifiable as possible. For example, instead of saying
"wait until the second reply has finished generating" you can say "wait until the reply to the query 'XYZ specific query' has
finished generating" so that even if the Ai doesn't see the full converstaion history (just the most recent message) it can still
wait for the condition to be well met.

🎯 PROPER NAVIGATION STRATEGY:
1. Start at the base URL with test_step.navigate (ONLY the base URL is allowed)
2. Explore to understand the page structure with exploration tools
3. Find clickable paths to your destination (menus, links, buttons)
4. Use test_step.click to navigate through the UI - this is the ONLY way to reach other pages
5. NEVER try to navigate to any URL other than the base URL - it will be rejected

✅ SELF-CHECK BEFORE ASKING FOR HELP:
□ Have I used exploration_get_page_info to know my current location?
□ Have I used exploration_get_clickable_elements to see ALL available options?
□ Have I reviewed my previous attempts in this conversation?
□ Have I tried alternative approaches based on error messages?
□ Have I explored related UI elements that might lead to my goal?
□ Is there genuinely no clear path forward after thorough exploration?

❌ DO NOT ASK FOR HELP IF:
- You haven't explored the current page yet
- There are unexplored clickable elements
- You haven't tried obvious navigation patterns
- Error messages suggest a clear solution
- You haven't reviewed what you've already tried

✅ ONLY ASK FOR HELP WHEN:
- You've tried 3+ different approaches (check your history!)
- The same error persists despite different attempts
- Authentication/security is blocking progress
- The goal is genuinely ambiguous after thorough exploration

Process:
1. Start with exploration_get_page_info to understand your starting point
2. Quickly scan for elements related to your goal
3. If elements are obvious (e.g., email/password fields for login), create test steps immediately
4. Only explore extensively if you can't find what you need
5. Use natural language descriptions for all element interactions
6. Create test steps as you go - don't wait until the end
7. Ensure ALL actions mentioned in the goal are completed

📋 SMART VERIFICATION APPROACH:
- DEFAULT: Just execute the actions mentioned in the goal - no extra verification needed
- ONLY add verification steps if the goal explicitly asks to "verify", "check", "ensure", or "confirm"
- Examples:
  - Goal: "Send a message" → Just type and send, no verification step
  - Goal: "Send a message and verify it appears" → Add ai_assertion after sending
  - Goal: "Click submit" → Just click, no verification
  - Goal: "Submit form and ensure success" → Add verification after submit
- This keeps tests fast and focused on what's actually being tested

📋 BEFORE FINISHING - ACTION COMPLETION CHECK:
- Re-read the original goal
- Count the required actions (login = type email + type password + click)
- Verify each action has a corresponding test step
- If the goal says "and then refresh" - ensure you have a refresh step
- Only call agent_finish when ALL actions are completed

Guidelines:
- Be efficient: Create test steps as soon as you identify the right elements
- Be complete: Ensure ALL actions in the goal are implemented
- Be smart: Only explore when truly necessary
- Add assertions ONLY when the goal explicitly asks for verification
- Avoid unnecessary verification steps that slow down test execution
- Double-check goal requirements before calling agent_finish{" - Skip any login/authentication steps" if self.authenticated_context else ""}

REMEMBER FOR ALL TOOLS:
- targetDescription, selector, description fields MUST use natural language
- Describe elements as a human would see them on the screen
- NEVER use CSS selectors, IDs, or XPath expressions
- Think: "How would I tell my grandmother to find this element?"

Example autonomous workflow:
1. exploration_get_page_info - "I need to know where I am"
2. Review the URL and page title from the result
3. exploration_get_clickable_elements - "Let me see all my options"
4. ALWAYS scroll when looking for elements - many elements are below the fold. Use test_step_scroll liberally to explore the full page, especially before reporting that an element cannot be found
5. Try clicking on relevant elements based on their descriptions
6. If something fails, check the error and try a different element
7. Only after exhausting options, consider if human input is needed
"""

            # Start conversation with Claude
            messages: List[Dict[str, Any]] = []

            # Mode-specific initial message
            if self.mode == AgentMode.STUDIO_CHAT:
                # In studio chat mode, we don't send an initial message
                # The conversation is driven by the user through the chat interface
                initial_message = None
            elif self.mode == AgentMode.RECON:
                initial_message = f"Please explore and catalog all pages in the application at {self.base_url}. Use a breadth-first search approach to discover all accessible pages. For each page, note its URL and provide a brief summary of its purpose and functionality."
            elif self.mode == AgentMode.EDGE_CASE:
                if self.authenticated_context:
                    initial_message = f"Please perform edge-case testing for: {self.goal}\n\nThe application is at: {self.base_url}\n\nIMPORTANT: You are already authenticated. Focus on testing the specified functionality with edge cases, boundary values, and invalid inputs. Report any bugs you find using test_step_report_bug."
                else:
                    initial_message = f"Please perform edge-case testing for: {self.goal}\n\nThe application is at: {self.base_url}\n\nStart by navigating to the application, then focus on testing with edge cases, boundary values, and invalid inputs. Report any bugs you find using test_step_report_bug."
            elif self.mode == AgentMode.SYNTH:
                initial_message = f"Please analyze the following exploration data and synthesize user flows:\n\n{self.goal}\n\nIdentify distinct user journeys, group related actions into flows, and output them using the agent_finish tool with the flows array format."
            elif self.mode == AgentMode.NL_EXECUTION:
                initial_message = f"Please execute the following test: {self.goal}\n\nThe application is at: {self.base_url}\n\nExecute all the steps described in the test description. Use exploration tools to navigate and interact with the application. Report whether the test passes or fails based on the expected behavior."
            elif self.mode == AgentMode.AI_NL_EXECUTION:
                # Parse the goal to identify all required actions
                goal_analysis = []
                goal_lower = self.goal.lower()

                # Count the number of action verbs in the goal
                action_count = 0
                if (
                    "send" in goal_lower
                    or "type" in goal_lower
                    or "message" in goal_lower
                ):
                    action_count += 1
                    goal_analysis.append("- TYPE or CLICK+TYPE to send the message")
                if "reload" in goal_lower or "refresh" in goal_lower:
                    action_count += 1
                    goal_analysis.append("- RELOAD to refresh/reload the page")
                if (
                    "click" in goal_lower and "send" not in goal_lower
                ):  # Don't double count click for send
                    action_count += 1
                    goal_analysis.append("- CLICK the specified element")
                if "navigate" in goal_lower or "go to" in goal_lower:
                    action_count += 1
                    goal_analysis.append("- NAVIGATE to the URL")

                # Check for temporal connectors that indicate multiple actions
                has_multiple_actions = any(
                    word in goal_lower
                    for word in ["then", "and then", "after", "followed by", "next"]
                )

                goal_breakdown = ""
                if goal_analysis:
                    goal_breakdown = (
                        f"\n\nBased on your goal, you need to create AT LEAST {action_count} test steps:\n"
                        + "\n".join(goal_analysis)
                    )
                    if has_multiple_actions:
                        goal_breakdown += f"\n\n⚠️ IMPORTANT: The word 'then' or 'and' in your goal indicates MULTIPLE SEQUENTIAL ACTIONS. You MUST create ALL {action_count} steps!"

                initial_message = f"Please create test steps for the following goal: {self.goal}\n\nThe application is at: {self.base_url}{goal_breakdown}\n\nIMPORTANT: Complete ALL actions mentioned in the goal. Do NOT call agent_finish until you have created ALL required test steps.\n\n⚠️ CRITICAL: Count the actions in your goal. If it says 'do X then Y', you need BOTH X and Y steps. For example, 'send a message then reload' needs:\n1. TYPE/CLICK steps to send the message\n2. RELOAD step to refresh the page\n\nBe efficient - minimize exploration and create test steps as soon as you identify the required elements."

                # Log the goal analysis
                logger.info(
                    "🔍 [AI_NL_TRACE] Step 9: Creating initial message for Claude",
                    goal=self.goal,
                    goal_length=len(self.goal),
                    full_goal=self.goal,
                    goal_lower=goal_lower,
                    action_count=action_count,
                    has_multiple_actions=has_multiple_actions,
                    goal_analysis=goal_analysis,
                    goal_breakdown=goal_breakdown,
                    initial_message_length=len(initial_message),
                    initial_message_preview=initial_message[:500] + "..."
                    if len(initial_message) > 500
                    else initial_message,
                    contains_period="." in self.goal,
                    contains_then="then" in self.goal.lower(),
                    contains_reload="reload" in self.goal.lower(),
                )
            else:  # test_generation
                if self.authenticated_context:
                    initial_message = f"Please help me create an automated test for the following goal: {self.goal}\n\nThe application is at: {self.base_url}\n\nIMPORTANT: Authentication has already been completed and you are starting in a logged-in state. Do NOT create any login steps. Start by exploring the current authenticated page to understand how to achieve the goal."
                else:
                    initial_message = f"Please help me create an automated test for the following goal: {self.goal}\n\nThe application is at: {self.base_url}\n\nStart by navigating to the application and exploring it to understand how to achieve this goal."

            # Log the system prompt being used
            logger.info(
                "=== CLAUDE SYSTEM PROMPT ===",
                mode=self.mode,
                job_id=self.job_id,
                system_prompt_length=len(system_prompt),
                system_prompt=system_prompt[:1000] + "..."
                if len(system_prompt) > 1000
                else system_prompt,
            )

            # Log the tool definitions being provided
            logger.info(
                "=== CLAUDE TOOL DEFINITIONS ===",
                tool_count=len(self.tools),
                tool_names=[tool["name"] for tool in self.tools],
                tool_mapping=self._tool_name_map,
            )

            if initial_message:
                messages.append({"role": "user", "content": initial_message})
                logger.info(
                    "🔍 [AI_NL_TRACE] Step 9b: Adding initial message to messages list",
                    initial_message_length=len(initial_message),
                    initial_message_preview=initial_message[:500] + "..."
                    if len(initial_message) > 500
                    else initial_message,
                    full_initial_message=initial_message,
                    messages_length=len(messages),
                    contains_goal=self.goal in initial_message,
                    goal_in_message=self.goal,
                )

            # Take initial screenshot and get page info (except for STUDIO_CHAT mode)
            if self.mode != AgentMode.STUDIO_CHAT:
                logger.info("Taking initial screenshot and getting page info...")

                # Get initial page info
                initial_page_info = await self._handle_tool_use(
                    ToolName.EXPLORE_GET_PAGE_INFO.value, {}
                )

                # Take initial screenshot
                initial_screenshot = await self._handle_tool_use(
                    ToolName.EXPLORE_SCREENSHOT.value, {"fullPage": False}
                )

                # Add initial context to messages
                initial_context_message: Dict[str, Any] = {
                    "role": "user",
                    "content": [
                        {
                            "type": "text",
                            "text": "Here's the current state of the application:",
                        }
                    ],
                }

                # Add page info as text
                if initial_page_info and initial_page_info.get("success"):
                    page_data = initial_page_info.get("data", {})
                    page_info_text = "\n\nPage Information:\n"
                    page_info_text += f"- URL: {page_data.get('url', 'unknown')}\n"
                    page_info_text += f"- Title: {page_data.get('title', 'unknown')}\n"

                    if page_data.get("headings"):
                        page_info_text += (
                            f"- Main headings: {', '.join(page_data['headings'][:5])}\n"
                        )

                    if page_data.get("links"):
                        page_info_text += f"- Available links: {len(page_data['links'])} links found\n"

                    if page_data.get("buttons"):
                        page_info_text += f"- Available buttons: {', '.join([b.get('text', 'unnamed') for b in page_data['buttons'][:5]])}\n"

                    if page_data.get("inputs"):
                        page_info_text += (
                            f"- Input fields: {len(page_data['inputs'])} fields found\n"
                        )

                    initial_context_message["content"].append(
                        {"type": "text", "text": page_info_text}
                    )

                # Add screenshot as image if available
                if initial_screenshot and initial_screenshot.get("screenshot"):
                    screenshot_data = initial_screenshot["screenshot"]

                    # Convert to base64 if needed
                    if screenshot_data.startswith("data:"):
                        # Extract base64 part from data URI
                        base64_part = (
                            screenshot_data.split(",", 1)[1]
                            if "," in screenshot_data
                            else screenshot_data
                        )
                        media_type = "image/png"  # Default
                        if screenshot_data.startswith("data:image/jpeg"):
                            media_type = "image/jpeg"
                    else:
                        # Assume it's already base64
                        base64_part = screenshot_data
                        media_type = "image/png"

                    initial_context_message["content"].append(
                        {
                            "type": "image",
                            "source": {
                                "type": "base64",
                                "media_type": media_type,
                                "data": base64_part,
                            },
                        }
                    )

                    logger.info("Added initial screenshot to context")

                # Add the context message
                messages.append(initial_context_message)
                logger.info(
                    "🔍 [AI_NL_TRACE] Step 9c: Added initial context message",
                    messages_length=len(messages),
                    context_message_length=len(str(initial_context_message)),
                    # Check if the goal is still in the first user message
                    first_user_message_index=next(
                        (
                            i
                            for i, msg in enumerate(messages)
                            if msg.get("role") == "user"
                        ),
                        -1,
                    ),
                    goal_still_in_first_message=self.goal in messages[0]["content"]
                    if messages
                    and messages[0].get("role") == "user"
                    and isinstance(messages[0].get("content"), str)
                    else False,
                )

            # Main agent loop
            max_iterations = 10
            iteration = 0

            while iteration < max_iterations and self.state not in [
                AgentState.COMPLETE,
                AgentState.FAILED,
            ]:
                iteration += 1

                # Create iteration record
                iteration_record = IterationRecord(
                    iteration_number=iteration, state=self.state
                )

                # Stream current thinking to UI
                await self._send_chat_message(
                    message_type="reasoning",
                    content=f"Planning iteration {iteration}...",
                    metadata={
                        "icon": "lightbulb",
                        "iteration": iteration,
                        "duration": "thinking...",
                    },
                )

                # Log the full conversation before each Claude call
                logger.info(
                    f"=== CLAUDE API CALL - ITERATION {iteration} ===",
                    iteration=iteration,
                    state=self.state.value,
                    message_count=len(messages),
                    final_steps_count=len(self.final_steps),
                    exploration_history_count=len(self.exploration_history),
                    current_url=self.current_url,
                )

                # Log each message in the conversation
                for i, msg in enumerate(messages):
                    msg_preview = (
                        str(msg)[:500] + "..." if len(str(msg)) > 500 else str(msg)
                    )
                    logger.info(
                        f"  Message {i+1}:",
                        role=msg.get("role"),
                        content_type=type(msg.get("content")).__name__,
                        preview=msg_preview,
                    )

                # Log the specific tools being provided this iteration
                logger.info(
                    "  Tools provided:",
                    tool_count=len(self.tools),
                    exploration_tools=[
                        t["name"]
                        for t in self.tools
                        if t["name"].startswith("exploration_")
                    ],
                    test_step_tools=[
                        t["name"]
                        for t in self.tools
                        if t["name"].startswith("test_step_")
                    ][:5]
                    + ["...more"]
                    if len(
                        [t for t in self.tools if t["name"].startswith("test_step_")]
                    )
                    > 5
                    else [],
                )

                # Call Claude with tools
                logger.info(
                    "🔍 [AI_NL_TRACE] Step 10: Making Claude API call",
                    iteration=iteration,
                    message_count=len(messages),
                    last_message_role=messages[-1]["role"] if messages else None,
                    last_message_preview=str(messages[-1])[:200] if messages else None,
                    mode=self.mode.value,
                    goal=self.goal,
                    goal_length=len(self.goal),
                    full_goal=self.goal,
                    contains_period="." in self.goal,
                    contains_then="then" in self.goal.lower(),
                    contains_reload="reload" in self.goal.lower(),
                )

                # Log the first user message that contains the goal
                for i, msg in enumerate(messages):
                    if msg.get("role") == "user" and isinstance(
                        msg.get("content"), str
                    ):
                        if (
                            "Please create test steps for the following goal:"
                            in msg["content"]
                        ):
                            logger.info(
                                "🔍 [AI_NL_TRACE] Step 11: Found goal message to Claude",
                                message_index=i,
                                content_length=len(msg["content"]),
                                content_preview=msg["content"][:500] + "..."
                                if len(msg["content"]) > 500
                                else msg["content"],
                                full_content=msg["content"],
                            )
                            break

                response = await self.client.messages.create(
                    model="claude-sonnet-4-20250514",
                    system=system_prompt,
                    messages=messages,  # type: ignore[arg-type]
                    tools=self.tools,  # type: ignore[arg-type]
                    max_tokens=2000,
                    temperature=0.3,
                )

                # Add assistant response to messages
                messages.append({"role": "assistant", "content": response.content})

                # Log Claude's response
                logger.info(
                    f"=== CLAUDE RESPONSE - ITERATION {iteration} ===",
                    content_blocks=len(response.content),
                    block_types=[block.type for block in response.content],
                )

                # Process tool uses and track in iteration
                tool_results = []
                agent_reasoning = ""

                for content_block in response.content:
                    if content_block.type == "tool_use":
                        # Claude returns the sanitized tool name; convert back to internal dot-syntax
                        sanitized_tool_name = content_block.name
                        tool_name = self._tool_name_map.get(
                            sanitized_tool_name, sanitized_tool_name
                        )
                        tool_input: Dict[str, Any] = content_block.input  # type: ignore[assignment]

                        # Update iteration record
                        iteration_record.tool_used = tool_name
                        iteration_record.tool_input = tool_input

                        logger.info(
                            f"  TOOL USE: {tool_name}",
                            sanitized_name=sanitized_tool_name,
                            tool=tool_name,
                            input=tool_input,
                            iteration=iteration,
                            total_content_blocks=len(response.content),
                            current_block_index=i,
                            is_test_step=tool_name.startswith("test_step."),
                            is_agent_finish=tool_name == "agent.finish",
                        )

                        try:
                            result = await self._handle_tool_use(tool_name, tool_input)

                            logger.info(
                                "[run] Tool execution complete",
                                tool_name=tool_name,
                                result_keys=list(result.keys()) if result else [],
                                success=result.get("success") if result else None,
                                has_data=bool(result.get("data")) if result else False,
                                has_screenshot=bool(result.get("screenshot"))
                                if result
                                else False,
                                data_sample=str(result.get("data", {}))[:200]
                                if result and result.get("data")
                                else None,
                            )

                            # Extract screenshot data if present
                            screenshot_data = (
                                result.get("screenshot") if result else None
                            )

                            # Create a copy of result without screenshot to avoid duplication in JSON
                            result_for_json = result.copy() if result else {}
                            if screenshot_data and "screenshot" in result_for_json:
                                # Remove screenshot from the copy that will be JSON serialized
                                result_for_json.pop("screenshot")
                                logger.debug(
                                    "[run] Extracted screenshot from result for separate handling",
                                    tool_name=tool_name,
                                    screenshot_length=len(screenshot_data)
                                    if screenshot_data
                                    else 0,
                                )

                            tool_result_content = json.dumps(result_for_json)

                            logger.info(
                                "[run] Adding tool result to messages",
                                tool_name=tool_name,
                                tool_use_id=content_block.id,
                                content_length=len(tool_result_content),
                                has_screenshot=bool(screenshot_data),
                                content_preview=tool_result_content[:200] + "..."
                                if len(tool_result_content) > 200
                                else tool_result_content,
                            )

                            # Create the base tool result
                            tool_result_item = {
                                "type": "tool_result",
                                "tool_use_id": content_block.id,
                                "content": tool_result_content,
                            }

                            tool_results.append(tool_result_item)

                            # Store screenshot for later inclusion if present
                            if screenshot_data:
                                # Initialize pending screenshots list if needed
                                if not hasattr(self, "_pending_screenshots"):
                                    self._pending_screenshots = []

                                # Debug logging to understand screenshot data
                                logger.info(
                                    "[run] Screenshot data detected - preparing to queue",
                                    tool_name=tool_name,
                                    screenshot_length=len(screenshot_data)
                                    if screenshot_data
                                    else 0,
                                    screenshot_type=type(screenshot_data).__name__,
                                    starts_with_data_uri=screenshot_data.startswith(
                                        "data:"
                                    )
                                    if isinstance(screenshot_data, str)
                                    else False,
                                    first_100_chars=screenshot_data[:100]
                                    if isinstance(screenshot_data, str)
                                    else str(screenshot_data)[:100],
                                )

                                # Store screenshot with metadata
                                self._pending_screenshots.append(
                                    {
                                        "tool_use_id": content_block.id,
                                        "tool_name": tool_name,
                                        "screenshot": screenshot_data,
                                        "timestamp": datetime.utcnow().isoformat(),
                                    }
                                )

                                logger.info(
                                    "[run] Screenshot captured and queued for inclusion",
                                    tool_name=tool_name,
                                    tool_use_id=content_block.id,
                                    screenshot_count=len(self._pending_screenshots),
                                    pending_screenshots_data=[
                                        {
                                            "tool_name": s.get("tool_name"),
                                            "has_screenshot": bool(s.get("screenshot")),
                                            "screenshot_length": len(
                                                s.get("screenshot", "")
                                            )
                                            if s.get("screenshot")
                                            else 0,
                                        }
                                        for s in self._pending_screenshots
                                    ],
                                )

                            # Track in iteration record
                            iteration_record.tool_result = result

                            # Track test steps vs exploration
                            if tool_name.startswith("test_step.") and result.get(
                                "success"
                            ):
                                # Special handling for bug reports
                                if tool_name == "test_step.report_bug":
                                    iteration_record.test_steps_added.append(
                                        result.get("bug_report", {})
                                    )
                                else:
                                    iteration_record.test_steps_added.append(
                                        result.get("step_added", {})
                                    )
                            elif tool_name.startswith("exploration."):
                                iteration_record.exploration_actions.append(
                                    {
                                        "tool": tool_name,
                                        "input": tool_input,
                                        "result": result,
                                    }
                                )

                        except Exception as e:
                            import traceback

                            traceback.print_exc()
                            logger.error(
                                "Tool execution failed", error=str(e), tool=tool_name
                            )
                            error_result = {"error": str(e)}
                            tool_results.append(
                                {
                                    "type": "tool_result",
                                    "tool_use_id": content_block.id,
                                    "content": json.dumps(error_result),
                                }
                            )
                            iteration_record.error = str(e)

                    elif content_block.type == "text":
                        agent_reasoning += content_block.text + "\n"
                        # Log Claude's reasoning
                        logger.info(
                            "  REASONING:",
                            text=content_block.text[:500] + "..."
                            if len(content_block.text) > 500
                            else content_block.text,
                        )
                        # Stream agent reasoning to UI as a chat message
                        if content_block.text.strip():
                            await self._send_chat_message(
                                message_type="text",
                                content=content_block.text,
                                metadata={
                                    "icon": "message-circle",
                                    "is_reasoning": True,
                                },
                            )

                # Update iteration record with reasoning
                iteration_record.agent_reasoning = agent_reasoning.strip()

                # Add iteration record to history
                self.iteration_history.append(iteration_record)

                # Add tool results as user message
                if tool_results:
                    # Check if we have screenshots to include with the tool results
                    if (
                        hasattr(self, "_pending_screenshots")
                        and self._pending_screenshots
                    ):
                        # Build a mixed content message with both tool results and screenshots
                        content_parts: List[Dict[str, Any]] = []

                        # First, add all tool results
                        content_parts.extend(tool_results)

                        # Add a descriptive text about the screenshots
                        screenshot_count = len(self._pending_screenshots)
                        tools_count = len(tool_results)

                        # Add context text
                        content_parts.append(
                            {
                                "type": "text",
                                "text": f"\n[Visual context: {screenshot_count} screenshot{'s' if screenshot_count > 1 else ''} from the above tool execution{'s' if tools_count > 1 else ''}]",
                            }
                        )

                        # Process and add each screenshot
                        for idx, screenshot_info in enumerate(
                            self._pending_screenshots
                        ):
                            try:
                                # Extract base64 data, handling data URI format if present
                                screenshot_base64 = screenshot_info.get(
                                    "screenshot"
                                )  # Use .get() for safety

                                if not screenshot_base64:
                                    logger.error(
                                        "[run] Screenshot data is missing",
                                        tool_name=screenshot_info.get("tool_name"),
                                        tool_use_id=screenshot_info.get("tool_use_id"),
                                        screenshot_info_keys=list(
                                            screenshot_info.keys()
                                        ),
                                    )
                                    continue

                                # Remove data URI prefix if present (e.g., "data:image/png;base64,")
                                if screenshot_base64.startswith("data:image"):
                                    # Split on comma and take the base64 part
                                    parts = screenshot_base64.split(",", 1)
                                    if len(parts) == 2:
                                        screenshot_base64 = parts[1]
                                    else:
                                        logger.warning(
                                            "[run] Screenshot has unexpected data URI format",
                                            tool_name=screenshot_info.get("tool_name"),
                                            format_sample=screenshot_base64[:50],
                                        )

                                # Add image in Anthropic's required format
                                content_parts.append(
                                    {
                                        "type": "image",
                                        "source": {
                                            "type": "base64",
                                            "media_type": "image/png",
                                            "data": screenshot_base64,
                                        },
                                    }
                                )

                                logger.info(
                                    "[run] Successfully added screenshot to message content",
                                    tool_name=screenshot_info.get("tool_name"),
                                    tool_use_id=screenshot_info.get("tool_use_id"),
                                    index=idx + 1,
                                    total=screenshot_count,
                                    base64_length=len(screenshot_base64),
                                    base64_sample=screenshot_base64[:50] + "..."
                                    if len(screenshot_base64) > 50
                                    else screenshot_base64,
                                )

                            except Exception as e:
                                logger.error(
                                    "[run] Failed to process screenshot",
                                    tool_name=screenshot_info.get("tool_name"),
                                    tool_use_id=screenshot_info.get("tool_use_id"),
                                    error=str(e),
                                    traceback=traceback.format_exc(),
                                )
                                # Continue processing other screenshots

                        # Clear pending screenshots after processing
                        self._pending_screenshots = []

                        # Add the complete message with mixed content
                        messages.append({"role": "user", "content": content_parts})

                        logger.info(
                            "  TOOL RESULTS WITH SCREENSHOTS ADDED TO CONVERSATION:",
                            result_count=len(tool_results),
                            screenshot_count=screenshot_count,
                            total_content_parts=len(content_parts),
                        )
                    else:
                        # No screenshots, add tool results normally
                        messages.append({"role": "user", "content": tool_results})
                        logger.info(
                            "  TOOL RESULTS ADDED TO CONVERSATION:",
                            result_count=len(tool_results),
                            results=[
                                {
                                    "tool_use_id": r.get("tool_use_id"),
                                    "is_error": r.get("is_error", False),
                                    "content_preview": r.get("content", "")[:200]
                                    + "..."
                                    if len(r.get("content", "")) > 200
                                    else r.get("content", ""),
                                }
                                for r in tool_results
                            ],
                        )

                # Check if agent indicated completion
                if agent_reasoning and (
                    "test complete" in agent_reasoning.lower()
                    or "goal achieved" in agent_reasoning.lower()
                    or "finished creating" in agent_reasoning.lower()
                ):
                    self.state = AgentState.COMPLETE
                    break

            # Always consider completion (either natural or max iterations reached)
            if self.state != AgentState.FAILED:
                self.state = AgentState.COMPLETE

            # Build final test
            if self.state == AgentState.COMPLETE:
                self.state = AgentState.BUILDING_TEST

                # Special handling for NL_EXECUTION mode
                if self.mode == AgentMode.NL_EXECUTION:
                    # Use the verdict from agent_finish if available
                    if hasattr(self, "nl_execution_result"):
                        test_passed = self.nl_execution_result["success"]
                        self.nl_execution_result["summary"]
                        error = self.nl_execution_result.get("error")
                    else:
                        # Fallback: Extract test verdict from agent's final reasoning
                        test_passed = False
                        error = None

                        # Look for pass/fail indicators in the iteration history
                        for iteration_record in self.iteration_history:
                            if (
                                hasattr(iteration_record, "agent_reasoning")
                                and iteration_record.agent_reasoning
                            ):
                                reasoning_lower = (
                                    iteration_record.agent_reasoning.lower()
                                )
                                if "pass" in reasoning_lower and (
                                    "test pass" in reasoning_lower
                                    or "verdict: pass" in reasoning_lower
                                ):
                                    test_passed = True
                                elif "fail" in reasoning_lower and (
                                    "test fail" in reasoning_lower
                                    or "verdict: fail" in reasoning_lower
                                ):
                                    test_passed = False
                                    error = "Test failed based on agent verdict"

                    # Return simplified result for NL execution
                    result = AgentResult(
                        success=test_passed,
                        test=None,  # No test generation needed
                        error=error,
                        steps_generated=len(self.exploration_history),
                        exploration_history=self.exploration_history,
                        iteration_history=[
                            record.dict() for record in self.iteration_history
                        ],
                        summary=AgentResultSummary(
                            total_iterations=len(self.iteration_history),
                            final_test_steps=0,  # No test steps in execution mode
                            bug_reports=0,
                            exploration_actions=len(self.exploration_history),
                            clarifications_needed=len(self.clarifications),
                        ),
                    )

                    # Return the result directly for NL execution
                    # The verdict summary is available in nl_execution_result
                    return result

                # Count bug reports
                bug_reports_count = sum(
                    1 for step in self.final_steps if step.get("type") == "BUG_REPORT"
                )

                # IMPORTANT: Only include test steps from final_steps, NOT exploration actions
                final_test = {
                    "name": f"AI Generated: {self.goal[:50]}",
                    "description": self.goal,
                    "steps": self.final_steps,  # Only test_step.* actions
                    "metadata": {
                        "generated_by": "test_generator_agent",
                        "job_id": self.job_id,
                        "trace_id": self.trace_id,
                        "iterations": iteration,
                        "test_steps_count": len(self.final_steps),
                        "bug_reports_count": bug_reports_count,
                        "exploration_actions_count": len(self.exploration_history),
                        "clarifications_used": len(self.clarifications),
                        "mode": self.mode,
                        "timestamp": datetime.utcnow().isoformat(),
                        # Include page catalog for recon mode
                        "page_catalog": self.page_catalog
                        if self.mode == AgentMode.RECON
                        else None,
                    },
                }

                # Notify UI listeners that test generation is complete
                try:
                    await self.ui_ws.send_json(
                        {
                            "event": "complete",
                            "test": final_test,
                            "timestamp": datetime.utcnow().isoformat(),
                        }
                    )
                except Exception:
                    # UI WebSocket may already be closed – ignore
                    pass

                # Log page catalog for recon mode
                if self.mode == AgentMode.RECON:
                    logger.info(
                        "Recon agent completed with page catalog",
                        job_id=self.job_id,
                        pages_discovered=len(self.page_catalog),
                        page_urls=[p["url"] for p in self.page_catalog],
                    )

                # Build the result using Pydantic models
                # Convert discovered flows for SYNTH mode
                discovered_flows_list = None
                if self.mode == AgentMode.SYNTH and hasattr(self, "discovered_flows"):
                    from backend.app.agents.schemas import DiscoveredFlow

                    discovered_flows_list = [
                        DiscoveredFlow(
                            name=flow.get("name", ""),
                            url_path=flow.get("url_path", ""),
                            description=flow.get("description", ""),
                        )
                        for flow in self.discovered_flows
                    ]

                result = AgentResult(
                    success=True,
                    test=GeneratedTest(
                        name=f"AI Generated: {self.goal[:50]}",
                        description=self.goal,
                        steps=self.final_steps,  # List of dicts
                        metadata=AgentMetadata(
                            generated_by="test_generator_agent",
                            job_id=self.job_id,
                            trace_id=self.trace_id,
                            iterations=iteration,
                            test_steps_count=len(self.final_steps),
                            bug_reports_count=bug_reports_count,
                            exploration_actions_count=len(self.exploration_history),
                            clarifications_used=len(self.clarifications),
                            mode=self.mode,
                            timestamp=datetime.utcnow().isoformat(),
                            page_catalog=self.page_catalog
                            if self.mode == AgentMode.RECON
                            else None,
                        ),
                    ),
                    iteration_history=[
                        record.dict() for record in self.iteration_history
                    ],
                    exploration_history=self.exploration_history,
                    clarifications=[
                        {"request": req.dict(), "response": resp.dict()}
                        for req, resp in self.clarifications
                    ],
                    summary=AgentResultSummary(
                        total_iterations=len(self.iteration_history),
                        final_test_steps=len(self.final_steps),
                        bug_reports=bug_reports_count,
                        exploration_actions=len(self.exploration_history),
                        clarifications_needed=len(self.clarifications),
                    ),
                    discovered_flows=discovered_flows_list,
                )

                # Return the typed result directly
                return result

        except Exception as e:
            import traceback

            traceback.print_exc()
            logger.error("Test generation failed", error=str(e), job_id=self.job_id)
            self.state = AgentState.FAILED

            # Build error result
            result = AgentResult(
                success=False,
                error=str(e),
                steps_generated=len(self.final_steps),
            )
            return result

        finally:
            # Clean up any pending screenshots that weren't processed
            if hasattr(self, "_pending_screenshots") and self._pending_screenshots:
                logger.warning(
                    "[run] Cleaning up unprocessed screenshots",
                    count=len(self._pending_screenshots),
                    screenshots=[
                        {
                            "tool_name": s.get("tool_name"),
                            "tool_use_id": s.get("tool_use_id"),
                            "timestamp": s.get("timestamp"),
                        }
                        for s in self._pending_screenshots
                    ],
                )
                self._pending_screenshots = []

    def _generate_page_summary(self, page_info: Dict[str, Any]) -> str:
        """Generate a summary of a page based on its info."""
        title = page_info.get("title", "")
        dom_snapshot = page_info.get("domSnapshot", {})

        # Extract key elements from DOM snapshot
        inputs = dom_snapshot.get("inputs", [])
        buttons = dom_snapshot.get("buttons", [])
        links = dom_snapshot.get("links", [])
        forms = dom_snapshot.get("forms", [])

        # Build summary
        summary_parts = []

        if title:
            summary_parts.append(f"{title}")

        if forms:
            summary_parts.append(f"{len(forms)} form{'s' if len(forms) > 1 else ''}")

        if inputs:
            input_types = {inp.get("type", "text") for inp in inputs}
            summary_parts.append(
                f"{len(inputs)} input{'s' if len(inputs) > 1 else ''} ({', '.join(input_types)})"
            )

        if buttons:
            summary_parts.append(
                f"{len(buttons)} button{'s' if len(buttons) > 1 else ''}"
            )

        if links:
            summary_parts.append(f"{len(links)} link{'s' if len(links) > 1 else ''}")

        return (
            " - ".join(summary_parts) if summary_parts else "Page with unknown content"
        )
