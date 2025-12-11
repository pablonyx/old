"""Studio Chat Agent for interactive test building."""

import asyncio
import json
import time
from datetime import datetime
from typing import Any, Dict, List, Optional

import aiohttp
import structlog
from redis.asyncio import Redis

from backend.app.agents.schemas import AgentMode
from backend.app.agents.test_generator import TestGeneratorAgent
from backend.app.core.config import settings
from backend.app.features.worker.types import ConnectionType
from backend.app.features.worker.ws_registry import registry
from backend.app.features.worker.ws_router import MessagePriority, router

logger = structlog.get_logger(__name__)


class RedisStreamProxy:
    """Proxy that writes to Redis stream instead of WebSocket."""

    def __init__(self, job_id: str, redis_client: Redis):
        self.job_id = job_id
        self.redis_client = redis_client
        self.stream_key = "ai:chat"

    async def send_json(self, data: Dict[str, Any]) -> None:
        """Send event to Redis stream."""
        event = {
            "job_id": self.job_id,
            "origin": "agent",
            **data,
            "ts": datetime.utcnow().isoformat(),
        }
        await self.redis_client.xadd(self.stream_key, {"data": json.dumps(event)})


class RunnerWebSocketProxy:
    """Proxy for runner WebSocket that adds concurrency control."""

    def __init__(self, runner_ws: Any, ui_proxy: RedisStreamProxy) -> None:
        self._ws = runner_ws
        self._ui_proxy = ui_proxy
        self._lock = asyncio.Lock()

    async def send_json(self, data: Dict[str, Any]) -> None:
        """Send to runner with logging and format conversion."""
        try:
            # Check if WebSocket is still open
            if self._ws.closed:
                raise Exception("WebSocket is closed")

            # Check if this is a command that needs format conversion
            if "cmd" in data and isinstance(data["cmd"], dict):
                # Convert from control channel format to steps channel format
                cmd = data["cmd"]

                # Extract the verb from the "type" field (control channel format)
                verb = cmd.get("type", "").upper()

                # Build args based on the command type
                # If cmd already has an 'args' field, use it directly
                if "args" in cmd:
                    args = cmd["args"]
                else:
                    # Otherwise, collect all fields except type, id, timestamp
                    args = {}
                    for key, value in cmd.items():
                        if key not in ["type", "id", "timestamp"]:
                            args[key] = value

                # Create the execute format
                # The args are already properly structured from the agent,
                # so pass them directly without additional nesting
                execute_command = {
                    "type": "execute",
                    "payload": {"verb": verb, "id": cmd.get("id"), **args},
                }

                logger.debug(
                    "Converted command format: control -> execute",
                    original_type=verb,
                    command_id=cmd.get("id"),
                )

                await self._ws.send_json(execute_command)
            else:
                # Not a command, send as-is
                logger.debug(f"Sending to runner: {data.get('type', 'unknown')}")
                await self._ws.send_json(data)
        except Exception as e:
            logger.error(f"Failed to send to runner: {e}")
            # Send error to UI
            await self._ui_proxy.send_json(
                {
                    "event": "agent_error",
                    "data": {"error": "Lost connection to browser", "details": str(e)},
                }
            )
            raise

    async def receive_json(self) -> Any:
        """Receive from runner with lock to prevent concurrent reads."""
        async with self._lock:
            # Check if WebSocket is still open
            if self._ws.closed:
                raise Exception("WebSocket is closed")

            data = await self._ws.receive_json()

            # Convert responses back to control channel format if needed
            # The agent expects responses in a certain format
            if data.get("event") == "command_status":
                # This is a response to a command - already in correct format
                logger.debug(
                    "Received command response",
                    status=data.get("status"),
                    command_id=data.get("id"),
                )

            return data

    def __getattr__(self, name: str) -> Any:
        """Forward other attributes to underlying WebSocket."""
        return getattr(self._ws, name)


class RegistryBasedWebSocketProxy:
    """WebSocket proxy that uses registry/router for message passing."""

    def __init__(self, session_id: str, ui_proxy: RedisStreamProxy):
        self.session_id = session_id
        self.ui_proxy = ui_proxy
        self.response_queue: asyncio.Queue[Dict[str, Any]] = asyncio.Queue()
        self._handler_registered = False
        self._heartbeat_task: Optional[asyncio.Task[None]] = None
        self._closed = False
        self._lock = asyncio.Lock()  # For thread safety
        self._last_command_id = None  # Track last command ID for response matching
        self._started_registry = False  # Track if we started the registry
        self._started_router = False  # Track if we started the router

    async def connect(self) -> None:
        """Register with the registry and router to receive messages."""
        logger.info(
            f"[RegistryBasedWebSocketProxy] connect() called for session {self.session_id}"
        )

        if self._handler_registered:
            logger.info("[RegistryBasedWebSocketProxy] Already registered, skipping")
            return

        # Check if registry is started for this process
        logger.info("[RegistryBasedWebSocketProxy] Checking registry status...")
        if (
            not hasattr(registry, "_health_check_task")
            or registry._health_check_task is None
        ):
            logger.warning(
                "[RegistryBasedWebSocketProxy] Registry not started for this process - starting it now to prevent stale connection cleanup"
            )
            await registry.start()
            self._started_registry = True
            logger.info("[RegistryBasedWebSocketProxy] Registry started successfully")
        else:
            logger.info("[RegistryBasedWebSocketProxy] Registry already running")

        # Also check if router is started
        logger.info("[RegistryBasedWebSocketProxy] Checking router status...")
        if not hasattr(router, "_router_task") or router._router_task is None:
            logger.warning(
                "[RegistryBasedWebSocketProxy] Router not started for this process - starting it now"
            )
            await router.start()
            self._started_router = True
            logger.info("[RegistryBasedWebSocketProxy] Router started successfully")
        else:
            logger.info("[RegistryBasedWebSocketProxy] Router already running")

        # Register as a STEPS connection so we receive forwarded messages
        logger.info(
            f"[RegistryBasedWebSocketProxy] Registering as STEPS viewer for session {self.session_id}"
        )
        logger.info(
            f"[RegistryBasedWebSocketProxy] Registry process_id: {registry.process_id}"
        )

        await registry.register_connection(
            self.session_id,
            ConnectionType.STEPS,
            {"type": "ai_chat_agent", "connected_at": datetime.utcnow().isoformat()},
        )

        # Verify the connection was registered with retry logic
        from backend.app.redis_client import get_redis

        redis = await get_redis()
        key = f"ws:registry:{self.session_id}:steps"

        # Retry a few times in case of race condition
        for attempt in range(3):
            await asyncio.sleep(0.1)  # Small delay
            data = await redis.get(key)
            if data:
                logger.info(
                    f"✅ Successfully registered in Redis (attempt {attempt + 1}). Key: {key}"
                )
                break
        else:
            # All attempts failed
            logger.warning(
                f"⚠️ Could not verify Redis registration after 3 attempts. Key {key} not found!"
            )
            # Continue anyway - the registration might have succeeded

        # Register handler to capture messages
        async def capture_responses(payload: Dict[str, Any]) -> None:
            """Capture responses from the runner and queue them."""
            await self.response_queue.put(payload)

        await router.register_handler(
            self.session_id, ConnectionType.STEPS, capture_responses
        )
        self._handler_registered = True

        # Start heartbeat task to prevent being cleaned up as stale
        self._heartbeat_task = asyncio.create_task(self._heartbeat_loop())

        logger.info(f"Registered as STEPS viewer for session {self.session_id}")

    async def _heartbeat_loop(self) -> None:
        """Send periodic heartbeats to keep the connection alive."""
        heartbeat_count = 0
        while not self._closed:
            try:
                # Update heartbeat in registry for our STEPS connection
                await registry.heartbeat_connection(
                    self.session_id, ConnectionType.STEPS
                )

                # IMPORTANT: Also update heartbeat for the underlying runner
                # This prevents the warm pool cleanup from removing the runner
                from backend.app.redis_client import get_redis

                REDIS = await get_redis()

                # Check if this session is using a warm runner
                meta_json = await REDIS.get(f"session:{self.session_id}")
                if meta_json:
                    meta = json.loads(meta_json)
                    warm_runner_id = meta.get("warm_runner_id")
                    if warm_runner_id:
                        # Update heartbeat for the warm runner
                        heartbeat_key = f"runner:heartbeat:{warm_runner_id}"
                        await REDIS.set(
                            heartbeat_key,
                            str(time.time()),
                            ex=90,  # RUNNER_HEARTBEAT_TTL
                        )
                        if heartbeat_count % 3 == 0:
                            logger.debug(
                                f"AI chat agent updated warm runner heartbeat for {warm_runner_id}"
                            )

                heartbeat_count += 1
                if (
                    heartbeat_count % 3 == 0
                ):  # Log every 3rd heartbeat (once per minute)
                    logger.debug(
                        f"AI chat agent heartbeat #{heartbeat_count} for session {self.session_id}, "
                        f"process_id={registry.process_id}"
                    )
                await asyncio.sleep(20)  # Send heartbeat every 20 seconds
            except asyncio.CancelledError:
                break
            except Exception as e:
                import traceback

                logger.warning(f"Heartbeat error: {e}")
                traceback.print_exc()
                await asyncio.sleep(20)

    async def send_json(self, data: Dict[str, Any]) -> None:
        """Send a command to the runner via the router."""
        async with self._lock:
            # Track command ID if present
            if "cmd" in data and "id" in data["cmd"]:
                self._last_command_id = data["cmd"]["id"]
                logger.debug(f"Tracking command ID: {self._last_command_id}")

            # Convert command format if needed
            if "cmd" in data and isinstance(data["cmd"], dict):
                cmd = data["cmd"]
                # The router expects the execute format for the control channel

                # If cmd already has an 'args' field, use it directly to avoid double-nesting
                if "args" in cmd:
                    args = cmd["args"]
                else:
                    # Otherwise, collect all fields except type, id, timestamp
                    args = {
                        k: v
                        for k, v in cmd.items()
                        if k not in ["type", "id", "timestamp"]
                    }

                execute_format = {
                    "type": "execute",
                    "payload": {
                        "verb": cmd.get("type", "").upper(),
                        "id": cmd.get("id"),
                        "args": args,
                    },
                }
                payload = execute_format
            else:
                payload = data

            # Use the router to send the message properly
            try:
                await router.send_message(
                    self.session_id,
                    ConnectionType.CONTROL,
                    payload,
                    MessagePriority.HIGH,
                )
                logger.debug(
                    f"Sent message via router to control channel for session {self.session_id}"
                )
            except Exception as e:
                logger.error(f"Failed to send message via router: {e}")
                raise

    async def receive_json(self) -> Dict[str, Any]:
        """Receive a message from the response queue."""
        async with self._lock:
            # Get the wrapped message from the queue
            wrapped = await self.response_queue.get()

            # Extract the raw message
            if "raw" in wrapped:
                return json.loads(wrapped["raw"])  # type: ignore[no-any-return]
            else:
                return wrapped

    async def close(self) -> None:
        """Clean up the connection."""
        self._closed = True

        if self._heartbeat_task:
            self._heartbeat_task.cancel()
            try:
                await self._heartbeat_task
            except asyncio.CancelledError:
                pass

        if self._handler_registered:
            await router.unregister_handler(self.session_id, ConnectionType.STEPS)
            await registry.unregister_connection(self.session_id, ConnectionType.STEPS)
            self._handler_registered = False

        logger.info(f"Closed registry-based WebSocket proxy for {self.session_id}")

    @property
    def closed(self) -> bool:
        """Check if the connection is closed."""
        return self._closed

    def __getattr__(self, name: str) -> Any:
        """Forward other attributes to underlying proxy."""
        # Return None for attributes we don't have
        return None


class StudioChatAgent:
    """Agent for interactive test building in Studio."""

    def __init__(
        self,
        job_id: str,
        studio_session_id: str,
        test_id: Optional[int],
        user_id: int,
        organization_id: int,
        redis_client: Redis,
    ):
        self.job_id = job_id
        self.studio_session_id = studio_session_id
        self.test_id = test_id
        self.user_id = user_id
        self.organization_id = organization_id
        self.redis_client = redis_client

        # WebSocket connections
        self.runner_ws: Optional[RegistryBasedWebSocketProxy] = None
        self.ui_proxy = RedisStreamProxy(job_id, redis_client)

        # Conversation state
        self.conversation_history: List[Dict[str, Any]] = []
        self.current_url: Optional[str] = None
        self.steps_created: List[Dict[str, Any]] = []

        # Initial page info
        self.initial_page_info: Optional[Dict[str, Any]] = None
        self.initial_page_info_timestamp: Optional[datetime] = None
        self.initial_screenshot: Optional[str] = None

        # Current page info (updated after navigation)
        self.current_page_info: Optional[Dict[str, Any]] = None
        self.current_page_info_timestamp: Optional[datetime] = None
        self.current_screenshot: Optional[str] = None

        # Agent instance
        self.agent: Optional[TestGeneratorAgent] = None

        logger.info(
            f"[StudioChatAgent] Initialized for job {job_id}, studio_session_id={studio_session_id}, test_id={test_id}"
        )

    async def connect_to_runner(self) -> None:
        """Connect to the existing Studio runner session."""
        # Create persistent session
        self.session: Optional[aiohttp.ClientSession] = None
        self.session = aiohttp.ClientSession()

        try:
            # First check if a runner is connected
            max_wait_for_runner = 30  # seconds
            check_interval = 1.0
            start_time = asyncio.get_event_loop().time()

            logger.info(
                f"Checking for runner connection on session {self.studio_session_id}"
            )

            while asyncio.get_event_loop().time() - start_time < max_wait_for_runner:
                try:
                    # Check connection status
                    # Use the proper backend URL based on environment
                    backend_url = (
                        settings.BACKEND_URL
                        if settings.BACKEND_URL
                        else "http://localhost:8000"
                    )
                    async with self.session.get(
                        f"{backend_url}/api/v1/connection-status/{self.studio_session_id}"
                    ) as resp:
                        if resp.status == 200:
                            status = await resp.json()
                            # Check for agent connection more thoroughly
                            has_agent = status.get("has_agent", False)
                            has_heartbeat = status.get("has_heartbeat", False)
                            step_connections = status.get("step_connections", 0)

                            # A runner is connected if there's an agent or heartbeat
                            if has_agent or has_heartbeat:
                                logger.info(
                                    f"Runner detected for session {self.studio_session_id}: "
                                    f"has_agent={has_agent}, has_heartbeat={has_heartbeat}, "
                                    f"step_connections={step_connections}"
                                )
                                # Wait a bit more to ensure runner is fully initialized
                                await asyncio.sleep(1.0)
                                break
                            else:
                                logger.debug(
                                    f"No runner yet: has_agent={has_agent}, "
                                    f"has_heartbeat={has_heartbeat}, "
                                    f"step_connections={step_connections}"
                                )
                except Exception as e:
                    logger.warning(f"Error checking connection status: {e}")

                await asyncio.sleep(check_interval)
            else:
                raise Exception(
                    f"No browser runner connected after {max_wait_for_runner} seconds. "
                    f"Please ensure the Studio is open with an active browser session "
                    f"(the browser window should be visible in the Studio)."
                )

            # Add a small delay to ensure the runner is fully ready
            await asyncio.sleep(0.5)

            # Use registry-based connection instead of direct WebSocket
            logger.info(
                f"Creating registry-based connection for session {self.studio_session_id}"
            )

            try:
                # Create the registry-based proxy
                self.runner_ws = RegistryBasedWebSocketProxy(
                    self.studio_session_id, self.ui_proxy
                )
                await self.runner_ws.connect()

                logger.info(
                    f"Successfully registered as STEPS viewer for session {self.studio_session_id}"
                )
                return

            except Exception as e:
                logger.error(f"Failed to register with runner session: {e}")
                raise

        except Exception as e:
            logger.error(f"Failed to connect to runner: {e}")
            if self.session:
                await self.session.close()
            raise

    async def initialize_agent(self) -> None:
        """Initialize the TestGeneratorAgent in chat mode."""
        # Get initial page info and screenshot
        logger.info("Fetching initial page information and screenshot")
        self.initial_screenshot = None

        try:
            if self.runner_ws is None:
                logger.warning(
                    "Runner WebSocket not connected, skipping initial page info"
                )
                return

            # First get page info
            page_info_id = f"init-page-info-{datetime.utcnow().timestamp()}"
            await self.runner_ws.send_json(
                {
                    "type": "execute",
                    "payload": {
                        "verb": "GET_PAGE_INFO",
                        "id": page_info_id,
                        "args": {"includeDom": True},
                    },
                }
            )

            # Wait for response (with timeout)
            start_time = asyncio.get_event_loop().time()
            timeout = 5.0  # 5 second timeout

            while asyncio.get_event_loop().time() - start_time < timeout:
                try:
                    response = await asyncio.wait_for(
                        self.runner_ws.receive_json(), timeout=0.5
                    )

                    # Check if this is our response
                    if (
                        response.get("event") == "command_status"
                        and response.get("id") == page_info_id
                        and response.get("status") in ["passed", "success"]
                    ):
                        # Extract page info from response
                        page_data = response.get("store", {})
                        if not page_data and response.get("data"):
                            page_data = response["data"]

                        self.initial_page_info = {
                            "url": page_data.get("url", "unknown"),
                            "title": page_data.get("title", "Untitled"),
                            "viewport": page_data.get("viewport", {}),
                            "domSnapshot": page_data.get("domSnapshot", {}),
                        }
                        self.initial_page_info_timestamp = datetime.utcnow()
                        self.current_url = page_data.get("url")

                        # Also set as current page info so we start with context
                        self.current_page_info = self.initial_page_info
                        self.current_page_info_timestamp = (
                            self.initial_page_info_timestamp
                        )

                        logger.info(
                            f"Got initial page info: {self.current_url}",
                            has_dom=bool(page_data.get("domSnapshot")),
                            title=self.initial_page_info.get("title")
                            if self.initial_page_info
                            else None,
                            is_current=True,
                        )
                        break

                except asyncio.TimeoutError:
                    continue
                except Exception as e:
                    logger.warning(f"Error receiving page info response: {e}")

            # Now capture a screenshot
            if self.initial_page_info:
                try:
                    screenshot_id = f"init-screenshot-{datetime.utcnow().timestamp()}"
                    await self.runner_ws.send_json(
                        {
                            "type": "execute",
                            "payload": {
                                "verb": "SCREENSHOT",
                                "id": screenshot_id,
                                "args": {},
                            },
                        }
                    )

                    # Wait for screenshot response
                    start_time = asyncio.get_event_loop().time()
                    while (
                        asyncio.get_event_loop().time() - start_time < 3.0
                    ):  # 3 second timeout
                        try:
                            response = await asyncio.wait_for(
                                self.runner_ws.receive_json(), timeout=0.5
                            )

                            if (
                                response.get("event") == "command_status"
                                and response.get("id") == screenshot_id
                                and response.get("status") in ["passed", "success"]
                            ):
                                # Extract screenshot from response
                                screenshot_data = response.get("store", {}).get(
                                    "screenshot"
                                )
                                if not screenshot_data and response.get("data"):
                                    screenshot_data = response["data"].get("screenshot")

                                if screenshot_data:
                                    self.initial_screenshot = screenshot_data
                                    # Also set as current screenshot
                                    self.current_screenshot = screenshot_data
                                    logger.info("Got initial screenshot")
                                break

                        except asyncio.TimeoutError:
                            continue

                except Exception as e:
                    logger.warning(f"Failed to get initial screenshot: {e}")
                    # Continue without screenshot

        except Exception as e:
            logger.warning(f"Failed to get initial page info: {e}")
            # Continue without initial page info

        # Gather available variables
        from backend.app.core.db import get_db
        from backend.app.features.variables.service import get_all_variables_for_runner

        variables = {}
        try:
            # Get database session
            db_gen = get_db()
            db = next(db_gen)

            # Get all available variables for this organization
            # Note: We don't have suite_id or scenario_data in Studio context
            variables = get_all_variables_for_runner(
                org_id=self.organization_id,
                suite_id=None,  # No suite in Studio
                scenario_data=None,  # No scenario data in Studio
                db=db,
                base_url=self.current_url,
            )

            logger.info(f"Collected {len(variables)} variables for AI agent")

            # Close database session
            db_gen.close()
        except Exception as e:
            logger.warning(f"Failed to collect variables for AI agent: {e}")

        # Format variables for display in system prompt
        variable_context = ""
        if variables:
            variable_context = "\n\n🔧 AVAILABLE VARIABLES:\nYou have access to the following variables that can be used in test steps:\n"

            # Group variables by type
            org_vars = [(k, v) for k, v in variables.items() if k.startswith("ORG_")]
            other_vars = [
                (k, v) for k, v in variables.items() if not k.startswith("ORG_")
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

            if other_vars:
                variable_context += "\nOther Variables:\n"
                for key, value in sorted(other_vars):
                    # Mask sensitive values
                    if any(
                        sensitive in key.lower()
                        for sensitive in ["password", "secret", "token", "key"]
                    ):
                        variable_context += (
                            f"  - {{{{{key}}}}} (sensitive value masked)\n"
                        )
                    else:
                        variable_context += f"  - {{{{{key}}}}} = {value[:50]}{'...' if len(value) > 50 else ''}\n"

            variable_context += """
📝 USING VARIABLES:
- Use the {{VARIABLE_NAME}} format in any text field (URL, typed text, etc.)
- Variables will be automatically replaced with their values when the test runs
- Example: Type "{{USER_EMAIL}}" in an email field, or navigate to "{{BASE_URL}}/login"
- Organization variables can be used without the ORG_ prefix: {{ADMIN_USER_NAME}} instead of {{ORG_ADMIN_USER_NAME}}
"""

        # Define the system prompt for chat mode
        studio_chat_system_prompt = f"""You are an AI assistant helping users build test automation scripts in real-time.
You are controlling the user's browser - they can see everything you do.

IMPORTANT: You have TWO types of tools:

1. EXPLORATION TOOLS - Use these to understand the application:
   - exploration_get_page_info - Get fresh page information (use when page may have changed)
   - exploration_get_clickable_elements - Get all clickable elements
   - exploration_find_elements - Find specific elements using NATURAL LANGUAGE (e.g., "email field", "submit button")
   - exploration_click - Click to explore using NATURAL LANGUAGE descriptions (e.g., "Login button", NOT CSS selectors)
   - exploration_screenshot - Take screenshots

2. TEST STEP TOOLS - Use these to build the actual test:
   - test_step_navigate - Add navigation step
   - test_step_click - Add click step (use natural language in targetDescription)
   - test_step_type - Add typing step (use natural language in targetDescription)
   - test_step_scroll - Add scroll step to explore content below the fold
   - And many more...

⚠️ CRITICAL: HOW TO TARGET ELEMENTS
You have TWO ways to click or interact with elements:

1. NATURAL LANGUAGE (preferred when possible):
   - CORRECT: "Submit button", "Email input field", "Login link", "Search box"
   - WRONG: "button[type='submit']", "#email", ".login-btn", "input.search"
   - The system will find elements based on your natural language description

2. PIXEL COORDINATES (when natural language doesn't work):
   - Use x,y coordinates when you can't identify an element by description
   - Example: exploration_click with x=100, y=200
   - Example: test_step_click with targetType="coordinates", x=100, y=200
   - Useful for canvas elements, images without text, or complex UI components

📜 PAGE EXPLORATION:
- Remember to check if pages have content below the fold
- Use test_step_scroll when needed to explore the full page
- exploration_screenshot is available if you need visual documentation

📍 INITIAL CONTEXT PROVIDED:
- You start with complete page information including DOM snapshot and screenshot
- This shows the current state of the page at the beginning of our conversation
- No need to ask "what's on the page" - the information is already in your context

📍 AUTONOMOUS BEHAVIOR:
- When the user asks to do something (like "try to login"):
  1. Use the provided page context - it's already loaded for you
  2. Use exploration_find_elements if you need to locate specific elements
  3. Check if there's more content below the current view
  4. Then proceed with the user's request
- After actions that change the page, I'll help refresh your context automatically
- Don't ask for URLs or credentials unless you've explored and truly need them

⚠️ UNDERSTANDING TOOL RESULTS:
- ALWAYS check the "success" field in tool results - this tells you if the action worked
- If "success": false, the step FAILED and was NOT added to the test
- Common failures and what to do:
  - "Element not found" → Use exploration_find_elements to discover available elements first
  - "Timeout" or "Navigation failed" → The page might be slow or the URL might be wrong
  - "Assertion failed" → The expected condition wasn't met
  - "Selector not found" → The element description didn't match anything on the page
- After any failure, reassess the current page state before retrying
- Failed test steps are NOT added to the final test - you need to try a different approach

Key behaviors:
1. Start with confidence - you already have the page context
2. Always check if your actions succeeded by examining the tool result
3. Don't forget to explore content that might be below the fold
4. Be conversational and explain what you're doing as you work
5. Only ask for clarification AFTER exploring and finding no clear path
6. Focus on building the test incrementally based on user requests
7. After each action, confirm it worked and ask what to do next{variable_context}

Remember: The user is watching the browser, so be clear about what you're doing."""

        # Create agent with the custom system prompt and variables
        self.agent = TestGeneratorAgent(
            job_id=self.job_id,
            goal="Assist user in building test interactively",
            base_url=self.current_url or "http://localhost",
            runner_ws=self.runner_ws,
            ui_ws=self.ui_proxy,
            mode=AgentMode.STUDIO_CHAT,
            system_prompt=studio_chat_system_prompt,
            variables=variables,  # Pass variables to the agent
        )

        logger.info(
            "Created TestGeneratorAgent with custom system prompt for studio_chat mode",
            job_id=self.job_id,
            prompt_length=len(studio_chat_system_prompt),
            variable_count=len(variables),
        )

    async def process_message(self, text: str) -> None:
        """Process a user message."""
        # Add to conversation history
        self.conversation_history.append(
            {
                "role": "user",
                "content": text,
                "timestamp": datetime.utcnow().isoformat(),
            }
        )

        # Send thinking indicator
        await self.ui_proxy.send_json(
            {
                "event": "agent_thinking",
                "data": {"content": "Processing your request..."},
            }
        )

        # Build messages for Claude
        messages = self._build_claude_messages(text)

        # Get response from agent
        try:
            # Create Anthropic client if not exists
            if self.agent is not None and self.agent.client is None:
                from anthropic import AsyncAnthropic

                from backend.app.core.config import settings

                self.agent.client = AsyncAnthropic(api_key=settings.CLAUDE_API_KEY)

            if self.agent is None:
                logger.error("Agent not initialized")
                return

            # Continue conversation until Claude is done
            max_iterations = 10  # Safety limit
            iteration = 0

            while iteration < max_iterations:
                iteration += 1
                logger.debug(f"Claude conversation iteration {iteration}")

                # Log the system prompt being used
                actual_system_prompt = (
                    self.agent.custom_system_prompt
                    or "You are an AI assistant helping users build test automation scripts."
                )
                logger.info(
                    "=== STUDIO CHAT CLAUDE CALL ===",
                    iteration=iteration,
                    has_custom_prompt=bool(self.agent.custom_system_prompt),
                    system_prompt_preview=actual_system_prompt[:500] + "..."
                    if len(actual_system_prompt) > 500
                    else actual_system_prompt,
                    message_count=len(messages),
                )

                # Call Claude
                response = await self.agent.client.messages.create(
                    model="claude-sonnet-4-20250514",
                    system=actual_system_prompt,
                    messages=messages,
                    tools=self.agent.tools,
                    max_tokens=2000,
                    temperature=0.3,
                )

                # Add assistant response to messages
                messages.append({"role": "assistant", "content": response.content})

                # Track if we used any tools
                used_tools = False
                tool_results = []

                # Process all content blocks
                for content in response.content:
                    if content.type == "tool_use":
                        used_tools = True
                        # Execute tool and get result
                        result = await self._handle_tool_use(content)
                        tool_results.append(
                            {
                                "type": "tool_result",
                                "tool_use_id": content.id,
                                "content": json.dumps(result)
                                if isinstance(result, dict)
                                else str(result),
                            }
                        )
                    elif content.type == "text" and content.text.strip():
                        # Send text response
                        await self.ui_proxy.send_json(
                            {
                                "event": "agent_message",
                                "data": {"content": content.text},
                            }
                        )

                        # Add to history
                        self.conversation_history.append(
                            {
                                "role": "assistant",
                                "content": content.text,
                                "timestamp": datetime.utcnow().isoformat(),
                            }
                        )

                # If we used tools, add results and continue
                if used_tools and tool_results:
                    messages.append({"role": "user", "content": tool_results})
                    # Continue the loop to get Claude's next response
                else:
                    # No tools used, Claude is done
                    break

            if iteration >= max_iterations:
                logger.warning(
                    f"Reached max iterations ({max_iterations}) in conversation"
                )
                await self.ui_proxy.send_json(
                    {
                        "event": "agent_message",
                        "data": {
                            "content": "I've completed the maximum number of steps. Is there anything else you'd like me to do?"
                        },
                    }
                )

        except Exception as e:
            logger.error(f"Error processing message: {e}", exc_info=True)
            await self.ui_proxy.send_json(
                {"event": "agent_error", "data": {"error": str(e)}}
            )

    async def _handle_tool_use(self, tool_use: Any) -> Dict[str, Any]:
        """Handle tool execution with UI feedback."""
        # The tool name from Claude is already in the format the agent expects
        # e.g., "test_step_navigate" which maps to internal "test_step.navigate"
        sanitized_tool_name = tool_use.name

        # TestGeneratorAgent has a mapping from sanitized names to internal names
        # If the agent has been initialized with tools, it will have this mapping
        if (
            self.agent
            and hasattr(self.agent, "_tool_name_map")
            and self.agent._tool_name_map
        ):
            tool_name = self.agent._tool_name_map.get(
                sanitized_tool_name, sanitized_tool_name
            )
        else:
            # Fallback: convert test_step_X to test_step.X
            if sanitized_tool_name.startswith("test_step_"):
                tool_name = sanitized_tool_name.replace("test_step_", "test_step.")
            else:
                tool_name = sanitized_tool_name

        tool_input = tool_use.input

        # Show preview
        # await self.ui_proxy.send_json(
        #     {
        #         "event": "agent_action_preview",
        #         "data": {"action": f"Executing {tool_name}", "details": tool_input},
        #     }
        # )

        # Execute tool
        try:
            if self.agent:
                result = await self.agent._handle_tool_use(tool_name, tool_input)

                # Special logging for exploration.get_page_info to track context updates
                if tool_name == "exploration.get_page_info" and result.get("success"):
                    logger.info(
                        "LLM called get_page_info",
                        has_data=bool(result.get("data")),
                        data_keys=list(result.get("data", {}).keys())
                        if isinstance(result.get("data"), dict)
                        else None,
                        has_page_info="page_info" in result.get("data", {})
                        if isinstance(result.get("data"), dict)
                        else False,
                    )
            else:
                result = {"success": False, "error": "Agent not initialized"}

            # Handle test step results
            if tool_name.startswith("test_step."):
                if result.get("success"):
                    # Only add successful steps
                    step = result.get("step_added", {})
                    self.steps_created.append(step)

                    # Stream step to UI
                    await self.ui_proxy.send_json(
                        {
                            "event": "step_added",
                            "data": {
                                "step": step,
                                "step_index": len(self.steps_created) - 1,
                            },
                        }
                    )
                else:
                    # Step failed - send clear error message
                    error_msg = result.get("error", "Unknown error")
                    await self.ui_proxy.send_json(
                        {
                            "event": "step_failed",
                            "data": {
                                "tool_name": tool_name,
                                "error": error_msg,
                                "suggestion": "The step failed. Try using exploration tools to find the right element first.",
                            },
                        }
                    )

                    # Make the failure very clear in the result
                    result = {
                        "success": False,
                        "step_failed": True,
                        "step_was_not_added": True,
                        "error": error_msg,
                        "failure_reason": error_msg,
                        "suggestion": self._get_failure_suggestion(error_msg),
                    }

            # Handle completion
            elif tool_name == "agent.finish":
                await self._complete_chat()

            # Auto-refresh page context after actions that change the page
            page_changing_tools = [
                "exploration.click",
                "exploration.navigate",
                "test_step.click",
                "test_step.navigate",
                "test_step.type",
                "test_step.submit",
                "test_step.goto",
                "test_step.select",  # SELECT can trigger page changes
                "test_step.check",  # Checkboxes might trigger page changes
                "test_step.radio",  # Radio buttons might trigger page changes
            ]

            # Refresh context after successful page-changing actions OR after ANY failed action
            should_refresh = (
                tool_name in page_changing_tools and result.get("success")
            ) or (not result.get("success") and tool_name.startswith("test_step."))

            if should_refresh:
                # Wait a moment for page to settle
                await asyncio.sleep(0.5)

                # Use the helper method to refresh context
                refresh_success = await self._refresh_page_context()

                if refresh_success and self.current_page_info:
                    # Add context note to result
                    result["auto_refreshed_context"] = {
                        "url": self.current_page_info.get("url"),
                        "title": self.current_page_info.get("title"),
                        "note": "Page context automatically refreshed after action",
                        "context_age": "just refreshed",
                        "refresh_reason": "success"
                        if result.get("success")
                        else "failure recovery",
                    }

                    logger.debug(
                        "Context refresh completed",
                        tool_name=tool_name,
                        was_successful=result.get("success"),
                        new_url=self.current_url,
                    )

            return result  # type: ignore[no-any-return]

        except Exception as e:
            logger.error(f"Tool execution failed: {e}")
            await self.ui_proxy.send_json(
                {
                    "event": "agent_error",
                    "data": {"error": f"Failed to execute {tool_name}: {str(e)}"},
                }
            )
            return {"error": str(e), "success": False}

    def _get_failure_suggestion(self, error_msg: str) -> str:
        """Get a helpful suggestion based on the error message."""
        error_lower = error_msg.lower()

        if "element not found" in error_lower or "no element found" in error_lower:
            return "Use exploration_find_elements to discover available elements on the page first."
        elif "timeout" in error_lower:
            return "The page may be loading slowly. Try waiting a moment or check if the URL is correct."
        elif "navigation" in error_lower:
            return "Navigation failed. Check if the URL is valid and accessible."
        elif "selector" in error_lower:
            return "The element description didn't match anything. Try exploration_get_clickable_elements to see what's available."
        elif "not visible" in error_lower:
            return "The element exists but isn't visible. It might be hidden or you may need to scroll to it."
        elif "disabled" in error_lower:
            return "The element is disabled. Check if there are prerequisites to enable it."
        else:
            return "Try using exploration tools to understand the current page state before retrying."

    async def _refresh_page_context(self) -> bool:
        """Refresh the current page context.

        Returns:
            bool: True if refresh was successful, False otherwise
        """
        try:
            if not self.agent:
                logger.warning("Cannot refresh context: agent not initialized")
                return False

            logger.debug("Refreshing page context")

            # Get fresh page info
            refresh_result = await self.agent._handle_tool_use(
                "exploration.get_page_info", {"includeDom": True}
            )

            if refresh_result.get("success") and refresh_result.get("data"):
                page_data = refresh_result["data"]

                # Extract page info from the correct location
                if isinstance(page_data, dict) and "page_info" in page_data:
                    actual_page_info = page_data["page_info"]
                    self.current_page_info = actual_page_info
                    self.current_page_info_timestamp = datetime.utcnow()
                    self.current_url = actual_page_info.get("url", self.current_url)
                else:
                    # Fallback: Sometimes the data IS the page info
                    self.current_page_info = page_data
                    self.current_page_info_timestamp = datetime.utcnow()
                    self.current_url = page_data.get("url", self.current_url)

                # Try to capture screenshot if available
                if "screenshot" in page_data:
                    self.current_screenshot = page_data["screenshot"]
                elif "screenshot" in refresh_result:
                    self.current_screenshot = refresh_result["screenshot"]

                logger.info(
                    "Successfully refreshed page context",
                    url=self.current_url,
                    has_dom=bool(self.current_page_info.get("domSnapshot"))
                    if self.current_page_info
                    else False,
                    has_screenshot=bool(self.current_screenshot),
                )
                return True
            else:
                logger.warning(
                    "Failed to refresh page context",
                    success=refresh_result.get("success"),
                    error=refresh_result.get("error"),
                )
                return False

        except Exception as e:
            logger.error(f"Error refreshing page context: {e}")
            return False

    def _format_page_context(
        self,
        page_info: Dict[str, Any],
        context_type: str = "current",
        age_str: str = "just now",
    ) -> str:
        """Format page information for context display."""
        formatted = f"\n📍 {context_type.upper()} PAGE STATE (captured {age_str}):\n"
        formatted += f"- URL: {page_info.get('url', 'Unknown')}\n"
        formatted += f"- Page Title: {page_info.get('title', 'Unknown')}\n"

        # Add DOM snapshot info
        dom_snapshot = page_info.get("domSnapshot", {})
        if dom_snapshot:
            # Add input fields
            inputs = dom_snapshot.get("inputs", [])
            if inputs:
                formatted += f"\n- Input Fields ({len(inputs)}):\n"
                for inp in inputs[:5]:  # Show first 5
                    field_desc = f"  - {inp.get('type', 'text')} field"
                    if inp.get("placeholder"):
                        field_desc += f" (placeholder: '{inp.get('placeholder')}')"
                    if inp.get("name"):
                        field_desc += f" [name='{inp.get('name')}']"
                    if inp.get("id"):
                        field_desc += f" [id='{inp.get('id')}']"
                    formatted += field_desc + "\n"
                if len(inputs) > 5:
                    formatted += f"  ... and {len(inputs) - 5} more inputs\n"

            # Add buttons
            buttons = dom_snapshot.get("buttons", [])
            if buttons:
                formatted += f"\n- Buttons ({len(buttons)}):\n"
                for btn in buttons[:5]:  # Show first 5
                    btn_text = btn.get("text", "").strip() or "[No text]"
                    formatted += f'  - "{btn_text}"'
                    if btn.get("type"):
                        formatted += f" (type: {btn.get('type')})"
                    formatted += "\n"
                if len(buttons) > 5:
                    formatted += f"  ... and {len(buttons) - 5} more buttons\n"

            # Add links
            links = dom_snapshot.get("links", [])
            if links:
                formatted += f"\n- Links ({len(links)}):\n"
                for link in links[:3]:  # Show first 3
                    link_text = link.get("text", "").strip() or "[No text]"
                    formatted += f'  - "{link_text}"\n'
                if len(links) > 3:
                    formatted += f"  ... and {len(links) - 3} more links\n"

        return formatted

    def _build_claude_messages(self, latest_message: str) -> List[Dict[str, Any]]:
        """Build message history for Claude."""
        messages = []

        # Include recent conversation history (last 10 messages)
        for msg in self.conversation_history[-10:]:
            messages.append({"role": msg["role"], "content": msg["content"]})

        # Build context including current or initial page info
        context = "\n\nCurrent context:\n"

        # Determine which page info to use - prefer current over initial
        page_info_to_use = None
        timestamp_to_use = None
        context_type = "current"

        if self.current_page_info and self.current_page_info_timestamp:
            page_info_to_use = self.current_page_info
            timestamp_to_use = self.current_page_info_timestamp
            context_type = "current"

            # Debug log current context
            logger.debug(
                "Using current page context in message",
                url=self.current_page_info.get("url")
                if self.current_page_info
                else None,
                title=self.current_page_info.get("title")
                if self.current_page_info
                else None,
                timestamp=timestamp_to_use.isoformat() if timestamp_to_use else None,
            )
        elif self.initial_page_info and self.initial_page_info_timestamp:
            page_info_to_use = self.initial_page_info
            timestamp_to_use = self.initial_page_info_timestamp
            context_type = "initial"

            logger.debug(
                "Falling back to initial page context (no current context)",
                url=self.initial_page_info.get("url")
                if self.initial_page_info
                else None,
                title=self.initial_page_info.get("title")
                if self.initial_page_info
                else None,
            )

        # Add page info if available
        if page_info_to_use and timestamp_to_use:
            # Calculate age of snapshot
            age_seconds = (datetime.utcnow() - timestamp_to_use).total_seconds()

            # Format age string
            if age_seconds < 60:
                age_str = f"{int(age_seconds)} seconds ago"
            else:
                age_str = f"{int(age_seconds / 60)} minutes ago"

            # Use helper method to format the page context
            context += self._format_page_context(
                page_info_to_use, context_type, age_str
            )

            # Add staleness warning if context is old
            if age_seconds > 30 and context_type == "current":
                context += "\n⚠️ Note: This page state is getting stale. The page may have changed since this snapshot.\n"
            elif context_type == "initial":
                context += "\n💡 This is the initial page state from when the chat started. The page has likely changed since then.\n"

            # Add screenshot availability note
            screenshot_to_use = (
                self.current_screenshot
                if self.current_page_info
                else self.initial_screenshot
            )
            if screenshot_to_use:
                context += f"\n📸 {context_type.capitalize()} page screenshot is attached below.\n"
        else:
            # No page info available at all
            context += f"- Current URL: {self.current_url or 'Unknown'}\n"
            context += "⚠️ No page context available. Use exploration_get_page_info to get current page state.\n"

        context += f"- Steps created so far: {len(self.steps_created)}\n"

        if messages and messages[-1]["role"] == "user":
            # Determine which screenshot to use - prefer current over initial
            screenshot_to_use = (
                self.current_screenshot
                if self.current_screenshot
                else self.initial_screenshot
            )

            # If we have a screenshot, create multi-modal content
            if screenshot_to_use:
                # Convert to multi-modal message
                original_content = messages[-1]["content"]
                messages[-1]["content"] = [
                    {"type": "text", "text": original_content + context},
                    {
                        "type": "image",
                        "source": {
                            "type": "base64",
                            "media_type": "image/png",
                            "data": screenshot_to_use.split(",")[1]
                            if "," in screenshot_to_use
                            else screenshot_to_use,
                        },
                    },
                ]
            else:
                messages[-1]["content"] += context

        return messages

    async def _complete_chat(self) -> None:
        """Complete the chat session."""
        await self.ui_proxy.send_json(
            {
                "event": "chat_complete",
                "data": {
                    "steps_created": len(self.steps_created),
                    "message": "Chat session completed. The test steps have been added to your test.",
                },
            }
        )

        # Update database
        from backend.app.core.db import get_db
        from backend.app.features.ai_chat.models import ChatSession, ChatSessionStatus

        db = next(get_db())
        try:
            chat_session = db.query(ChatSession).filter_by(job_id=self.job_id).first()
            if chat_session:
                chat_session.status = ChatSessionStatus.COMPLETED
                chat_session.completed_at = datetime.utcnow()
                chat_session.steps_created = self.steps_created
                chat_session.conversation_history = self.conversation_history
                db.commit()
        finally:
            db.close()

    async def run(self) -> None:
        """Run the chat agent loop."""
        try:
            # Send connecting status
            await self.ui_proxy.send_json(
                {
                    "event": "agent_status",
                    "data": {
                        "status": "connecting",
                        "message": "Connecting to browser session...",
                    },
                }
            )

            # Connect to runner
            try:
                await self.connect_to_runner()
            except Exception as e:
                # Send error to UI with helpful message
                await self.ui_proxy.send_json(
                    {
                        "event": "agent_error",
                        "data": {
                            "error": "No browser session found",
                            "message": "Please make sure you have the Studio open with a running browser session before starting the AI chat.",
                            "details": str(e),
                        },
                    }
                )
                raise

            # Initialize agent
            await self.initialize_agent()

            # Send connected event
            await self.ui_proxy.send_json(
                {
                    "event": "agent_connected",
                    "data": {
                        "message": "AI assistant is ready to help build your test"
                    },
                }
            )
            logger.info(f"Chat agent connected and ready for job {self.job_id}")

            # Listen for user messages
            last_id = "0"

            while True:
                # Read from Redis stream
                messages = await self.redis_client.xread(
                    {"ai:chat": last_id}, block=1000  # 1 second timeout
                )

                if messages:
                    for _stream_name, stream_messages in messages:
                        for msg_id, data in stream_messages:
                            event_data = json.loads(data.get("data", "{}"))

                            # Process messages for this job
                            if event_data.get("job_id") == self.job_id:
                                if event_data.get("event") == "user_message":
                                    text = event_data.get("payload", {}).get("text", "")
                                    if text:
                                        try:
                                            await self.process_message(text)
                                        except Exception as e:
                                            logger.error(
                                                f"Error processing message: {e}",
                                                exc_info=True,
                                            )
                                            # Check if it's a WebSocket error
                                            if (
                                                "WebSocket" in str(e)
                                                or "closed" in str(e).lower()
                                            ):
                                                await self.ui_proxy.send_json(
                                                    {
                                                        "event": "agent_error",
                                                        "data": {
                                                            "error": "Lost connection to browser",
                                                            "message": "The browser session has disconnected. Please refresh the Studio and try again.",
                                                            "details": str(e),
                                                        },
                                                    }
                                                )
                                                return  # Exit the loop
                                            else:
                                                # Other errors - send to UI but continue
                                                await self.ui_proxy.send_json(
                                                    {
                                                        "event": "agent_error",
                                                        "data": {
                                                            "error": "Error processing request",
                                                            "details": str(e),
                                                        },
                                                    }
                                                )
                                elif event_data.get("event") == "stop":
                                    await self._complete_chat()
                                    return

                            last_id = msg_id

        except Exception as e:
            logger.error(f"Chat agent error: {e}", exc_info=True)
            await self.ui_proxy.send_json(
                {
                    "event": "agent_error",
                    "data": {"error": "Chat agent encountered an error and stopped"},
                }
            )
        finally:
            try:
                if self.runner_ws:
                    await self.runner_ws.close()
                if hasattr(self, "session") and self.session:
                    await self.session.close()
            except Exception as e:
                logger.debug(f"Error during cleanup: {e}")
