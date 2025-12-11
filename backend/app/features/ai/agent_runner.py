"""Agent runner for AI_NL_EXECUTION mode."""

import asyncio
import json
import os
import uuid
from datetime import datetime
from typing import Any, Dict, List, Optional

import structlog
from fastapi import HTTPException

from backend.app.agents.schemas import (
    AgentMode,
    AgentResult,
)
from backend.app.agents.test_generator import TestGeneratorAgent
from backend.app.features.ai.schemas import (
    ExecuteObjectiveRequest,
    ExecuteObjectiveResponse,
)
from backend.app.features.worker.types import ConnectionType
from backend.app.features.worker.ws_router import MessagePriority, router

logger = structlog.get_logger(__name__)

# Load verb mapping from shared JSON
VERB_MAPPING_PATH = os.path.join(
    os.path.dirname(__file__), "../../../../shared/verbAlias.json"
)
with open(VERB_MAPPING_PATH, "r") as f:
    VERB_MAPPING = json.load(f)


class RunnerProxy:
    """Proxy for communicating with the runner via WebSocket control channel."""

    def __init__(self, session_id: str):
        self.session_id = session_id
        self._command_futures: Dict[str, asyncio.Future[Dict[str, Any]]] = {}
        self._closed = False
        logger.info(f"[RunnerProxy] Initialized for session {session_id}")

    async def send_json(self, payload: Dict[str, Any]) -> None:
        """Send a command to the runner via control WebSocket."""
        logger.debug(
            "[RunnerProxy] send_json called", payload=payload, closed=self._closed
        )

        if self._closed:
            logger.error("[RunnerProxy] Attempting to send on closed proxy")
            raise RuntimeError("RunnerProxy is closed")

        try:
            # Check if this is a wrapped command from TestGeneratorAgent
            if "cmd" in payload and isinstance(payload["cmd"], dict):
                # Extract the actual command
                cmd = payload["cmd"]
                logger.info(
                    "[RunnerProxy] Processing wrapped command",
                    cmd_type=cmd.get("type"),
                )

                # Generate command ID if not present
                if "id" not in cmd:
                    cmd["id"] = f"cmd-{uuid.uuid4()}"

                # Check if command is already pending
                if cmd["id"] in self._command_futures:
                    logger.warning(
                        f"[RunnerProxy] Command {cmd['id']} already pending, skipping duplicate",
                        verb=cmd.get("type"),
                    )
                    return

                # Create future for this command
                future: asyncio.Future[Dict[str, Any]] = asyncio.Future()
                self._command_futures[cmd["id"]] = future
                logger.debug(f"[RunnerProxy] Created future for command {cmd['id']}")

                # Convert to execute format for runner-v2
                # Extract verb from the "type" field
                verb = cmd.get("type", "").upper()

                # Get args - if cmd has "args" field, use it directly
                if "args" in cmd:
                    args = cmd["args"]
                else:
                    # Otherwise collect all fields except type, id, timestamp
                    args = {
                        k: v
                        for k, v in cmd.items()
                        if k not in ["type", "id", "timestamp"]
                    }

                # Build execute format
                execute_message: Dict[str, Any] = {
                    "type": "execute",
                    "payload": {"verb": verb, "id": cmd["id"], "args": args},
                }

                logger.info(
                    "[RunnerProxy DEBUG] Sending execute message via router",
                    session_id=self.session_id,
                    command_id=cmd["id"],
                    verb=verb,
                    connection_type="CONTROL",
                    execute_message_keys=list(execute_message.keys()),
                    payload_keys=list(execute_message["payload"].keys()),
                )

                # Send via router
                await router.send_message(
                    self.session_id,
                    ConnectionType.CONTROL,
                    execute_message,
                    MessagePriority.HIGH,
                )

                logger.info(
                    "[RunnerProxy] Command sent successfully via router",
                    session_id=self.session_id,
                    command_id=cmd["id"],
                    verb=verb,
                    now_pending=list(self._command_futures.keys()),
                )
            else:
                # Not a wrapped command, send as-is
                logger.info("[RunnerProxy] Processing unwrapped command")

                # Generate command ID if not present
                if "id" not in payload:
                    payload["id"] = f"cmd-{uuid.uuid4()}"

                # Create future for this command
                future2: asyncio.Future[Dict[str, Any]] = asyncio.Future()
                self._command_futures[payload["id"]] = future2

                # Send command via WebSocket router
                await router.send_message(
                    self.session_id,
                    ConnectionType.CONTROL,
                    payload,
                    MessagePriority.HIGH,
                )
                logger.info(
                    "[RunnerProxy] Sent unwrapped command via router",
                    session_id=self.session_id,
                    command_id=payload["id"],
                    command_type=payload.get("type"),
                )
        except Exception as e:
            logger.error(
                "[RunnerProxy] Failed to send command", error=str(e), exc_info=True
            )

            # Clean up future if send failed
            command_id = None
            if "cmd" in payload and isinstance(payload["cmd"], dict):
                command_id = payload["cmd"].get("id")
            else:
                command_id = payload.get("id")

            if command_id and command_id in self._command_futures:
                del self._command_futures[command_id]
            raise RuntimeError(
                f"Failed to send command to runner for session {self.session_id}: {str(e)}"
            ) from e

    async def receive_json(self) -> Dict[str, Any]:
        """Wait for a response from the runner."""
        logger.debug(
            "[RunnerProxy] receive_json called",
            closed=self._closed,
            pending_futures=len(self._command_futures),
        )

        if self._closed:
            logger.error("[RunnerProxy] Attempting to receive on closed proxy")
            raise RuntimeError("RunnerProxy is closed")

        # Wait for any pending command to complete
        if self._command_futures:
            # Get the oldest pending future
            cmd_id = next(iter(self._command_futures))
            future = self._command_futures[cmd_id]

            logger.info(f"[RunnerProxy] Waiting for response to command {cmd_id}")

            try:
                # Wait for response with timeout
                result = await asyncio.wait_for(future, timeout=30.0)
                # Don't delete here - already deleted in handle_runner_response
                logger.info(
                    f"[RunnerProxy] Received response for command {cmd_id}",
                    result=result,
                )
                return result
            except asyncio.TimeoutError:
                logger.error(f"[RunnerProxy] Timeout waiting for command {cmd_id}")
                # Only delete on timeout since it wasn't processed
                if cmd_id in self._command_futures:
                    del self._command_futures[cmd_id]
                return {
                    "event": "runner_status",
                    "status": "failed",
                    "error": "Command timeout",
                }

        # No pending commands
        logger.debug("[RunnerProxy] No pending commands, returning idle")
        return {"event": "idle"}

    def handle_runner_response(self, response: Dict[str, Any]) -> None:
        """Handle response from runner, matching it to pending command."""
        cmd_id = response.get("id")
        logger.info(
            "[RunnerProxy DEBUG] ✅ handle_runner_response CALLED!",
            response_id=cmd_id,
            response_event=response.get("event"),
            response_status=response.get("status"),
            response_verb=response.get("verb"),
            response_keys=list(response.keys()),
            pending_futures=list(self._command_futures.keys()),
            pending_count=len(self._command_futures),
        )

        # Only process responses for commands we're waiting for
        if cmd_id and cmd_id in self._command_futures:
            future = self._command_futures.get(cmd_id)
            if future and not future.done():
                future.set_result(response)
                logger.info(f"[RunnerProxy] Resolved future for command {cmd_id}")

                # Clean up to prevent duplicate processing
                del self._command_futures[cmd_id]
            else:
                logger.warning(
                    f"[RunnerProxy] Future for command {cmd_id} already completed"
                )
        else:
            # This might be a duplicate or late response
            logger.debug(
                f"[RunnerProxy] Received response for unknown/completed command {cmd_id}, "
                f"pending: {list(self._command_futures.keys())}"
            )

    async def close(self, wait_for_pending: bool = True, timeout: float = 5.0) -> None:
        """Close the proxy and optionally wait for pending futures.

        Args:
            wait_for_pending: If True, wait for pending commands to complete
            timeout: Maximum time to wait for pending commands (seconds)
        """
        logger.info(f"[RunnerProxy] Closing proxy for session {self.session_id}")

        # Wait for pending commands if requested
        if wait_for_pending and self._command_futures:
            pending_futures = [
                future for future in self._command_futures.values() if not future.done()
            ]

            if pending_futures:
                logger.info(
                    f"[RunnerProxy] Waiting for {len(pending_futures)} pending commands "
                    f"(timeout={timeout}s)"
                )

                try:
                    # Wait for all pending futures with timeout
                    await asyncio.wait_for(
                        asyncio.gather(*pending_futures, return_exceptions=True),
                        timeout=timeout,
                    )
                    logger.info("[RunnerProxy] All pending commands completed")
                except asyncio.TimeoutError:
                    logger.warning(
                        f"[RunnerProxy] Timeout waiting for pending commands, "
                        f"{len([f for f in pending_futures if not f.done()])} still pending"
                    )

        self._closed = True

        # Cancel any remaining futures
        for cmd_id, future in self._command_futures.items():
            if not future.done():
                logger.debug(f"[RunnerProxy] Cancelling future for command {cmd_id}")
                future.cancel()
        self._command_futures.clear()


class UISubstepCollector:
    """Collects substeps for UI display and sends them in real-time."""

    def __init__(self, session_id: str, step_id: Optional[str] = None) -> None:
        self.substeps: List[Dict[str, Any]] = []
        self.session_id = session_id
        self.step_id = step_id
        logger.info(
            f"[UISubstepCollector] Initialized with session_id={session_id}, step_id={step_id}"
        )

    async def send_json(self, payload: Dict[str, Any]) -> None:
        """Collect events and send them to the UI in real-time."""
        event_type = payload.get("event")

        # Handle agent_message events from TestGeneratorAgent
        if event_type == "agent_message":
            data = payload.get("data", {})
            message_type = data.get("type")

            # Extract verb and content from step_details if available
            step_details = data.get("step_details", {})
            verb = step_details.get("verb", "")

            # Build content from step_details if content is empty
            content = data.get("content", "")
            if not content and step_details:
                # Create meaningful content from step details
                config = step_details.get("config", {})
                if verb == "NAVIGATE":
                    content = f"Navigate to {config.get('url', 'page')}"
                elif verb == "TYPE":
                    text = config.get("text") or config.get("value", "")
                    target = config.get("targetDescription", "field")
                    content = f"Type '{text}' into {target}"
                elif verb == "CLICK":
                    target = config.get("targetDescription", "element")
                    content = f"Click on {target}"
                elif verb == "SCREENSHOT":
                    content = "Take screenshot"
                elif verb == "GET_PAGE_INFO":
                    content = "Get page information"
                elif verb == "FIND_ELEMENTS":
                    target = config.get("targetDescription", "elements")
                    content = f"Find {target}"
                elif verb == "GET_CLICKABLE_ELEMENTS":
                    content = "Get clickable elements"
                elif verb == "WAIT":
                    content = f"Wait for {config.get('condition', 'condition')}"
                else:
                    # Fallback to title or verb
                    content = config.get("title", verb)

            # Create substep from agent message
            agent_substep = {
                "id": data.get("id", str(uuid.uuid4())),
                "type": message_type or "info",
                "verb": verb,  # Add verb field for frontend
                "content": content,
                "status": "completed" if message_type == "thinking" else "running",
                "timestamp": data.get("timestamp", datetime.utcnow().isoformat()),
                "metadata": data.get("metadata", {}),
            }
            self.substeps.append(agent_substep)

            # Send substep update to UI
            ui_message = {
                "event": "ai_nl_substep",
                "stepId": self.step_id,  # Include the step ID
                "data": {
                    "substep": agent_substep,
                    "total_substeps": len(self.substeps),
                },
            }

            try:
                await router.send_message(
                    self.session_id,
                    ConnectionType.STEPS,
                    ui_message,
                    MessagePriority.HIGH,
                )
                logger.info(
                    "Sent AI_NL substep to UI from agent_message",
                    session_id=self.session_id,
                    substep_type=agent_substep["type"],
                    content_preview=agent_substep["content"][:50]
                    if agent_substep["content"]
                    else "No content",
                )
            except Exception as e:
                logger.error(f"Failed to send substep to UI: {e}")
            return

        # Create substep based on event type (original logic)
        substep: Optional[Dict[str, Any]] = None

        if event_type == "thinking":
            substep = {
                "id": str(uuid.uuid4()),
                "type": "thinking",
                "content": payload.get("data", {}).get("message", ""),
                "status": "completed",
                "timestamp": datetime.utcnow().isoformat(),
            }
            self.substeps.append(substep)

        elif event_type == "tool_call":
            substep = {
                "id": str(uuid.uuid4()),
                "type": "tool_call",
                "content": f"{payload.get('data', {}).get('tool', '')}",
                "metadata": payload.get("data", {}).get("input", {}),
                "status": "running",
                "timestamp": datetime.utcnow().isoformat(),
            }
            self.substeps.append(substep)

        elif event_type == "tool_result":
            # Update the last tool_call to completed
            for s in reversed(self.substeps):
                if s["type"] == "tool_call" and s["status"] == "running":
                    s["status"] = "completed"
                    break

            # Add result info if significant
            result_data = payload.get("data", {}).get("result", {})
            if result_data.get("error"):
                substep = {
                    "id": str(uuid.uuid4()),
                    "type": "error",
                    "content": result_data.get("error"),
                    "status": "failed",
                    "timestamp": datetime.utcnow().isoformat(),
                }
                self.substeps.append(substep)

        elif event_type == "error":
            substep = {
                "id": str(uuid.uuid4()),
                "type": "error",
                "content": payload.get("data", {}).get("message", ""),
                "status": "failed",
                "timestamp": datetime.utcnow().isoformat(),
            }
            self.substeps.append(substep)

        elif event_type == "cost_update":
            # Could add cost tracking substep if desired
            pass

        # Send substep update to UI via steps channel
        if substep:
            ui_message = {
                "event": "ai_nl_substep",
                "stepId": self.step_id,  # Include the step ID
                "data": {"substep": substep, "total_substeps": len(self.substeps)},
            }

            try:
                # Send to steps channel viewers
                await router.send_message(
                    self.session_id,
                    ConnectionType.STEPS,
                    ui_message,
                    MessagePriority.HIGH,
                )
                logger.info(
                    "Sent AI_NL substep to UI",
                    session_id=self.session_id,
                    substep_type=substep["type"],
                )
            except Exception as e:
                logger.error(f"Failed to send substep to UI: {e}")

    async def receive_json(self) -> Dict[str, Any]:
        """Not used for UI collector."""
        await asyncio.sleep(0.1)
        return {"event": "idle"}


async def run_agent(req: ExecuteObjectiveRequest) -> ExecuteObjectiveResponse:
    """Run the TestGeneratorAgent in AI_NL_EXECUTION mode."""
    job_id = f"ai_nl_{uuid.uuid4()}"

    # Get timeout from request or use default (120 seconds for AI NL)
    timeout_ms = req.timeout if hasattr(req, "timeout") else 120000  # 2 minutes default
    timeout_seconds = timeout_ms / 1000.0

    # TRACE: Step 6 - run_agent receives request
    logger.info(
        "🔍 [AI_NL_TRACE] Step 6: run_agent received request",
        job_id=job_id,
        session_id=req.session_id,
        objective=req.objective,
        objective_length=len(req.objective),
        objective_preview=req.objective[:50]
        if len(req.objective) > 50
        else req.objective,
        full_objective=req.objective,
        contains_period="." in req.objective,
        contains_then="then" in req.objective.lower(),
        contains_reload="reload" in req.objective.lower(),
        current_url=req.current_url,
        step_id=req.step_id,
        has_step_id=bool(req.step_id) if hasattr(req, "step_id") else False,
        step_id_value=req.step_id if hasattr(req, "step_id") else None,
        request_type=type(req).__name__,
        note="NOW USING TESTGENERATORAGENT FOR ALL AI_NL EXECUTION",
    )

    runner_proxy = RunnerProxy(req.session_id)
    # Get step_id from request if provided
    ui_collector = UISubstepCollector(req.session_id, req.step_id)

    # Check if runner is connected before proceeding
    logger.info("[RUN_AGENT] Checking for runner connection", session_id=req.session_id)

    from backend.app.features.worker.ws_registry import registry

    # First check direct connections
    connections = await registry.get_session_connections(req.session_id)
    control_connections = [
        c for c in connections if c.connection_type == ConnectionType.CONTROL
    ]

    # If no direct control connection, check if this session has warm pool mappings
    if not control_connections:
        logger.info(
            "[RUN_AGENT] No direct control connection, checking warm pool mappings",
            session_id=req.session_id,
        )

        # Check if any warm runner is mapped to this session
        has_control = await registry.has_connection(
            req.session_id, ConnectionType.CONTROL
        )

        if has_control:
            logger.info(
                "[RUN_AGENT] Found control connection via warm pool mapping",
                session_id=req.session_id,
            )
            # Create a dummy connection info to satisfy the check
            # The actual routing will be handled by the router using session mappings
            control_connections = [
                # This is a placeholder - the router will handle the actual routing
                type(
                    "DummyConnection", (), {"connection_type": ConnectionType.CONTROL}
                )()
            ]
        else:
            logger.error(
                "[RUN_AGENT] No runner connected to control channel (checked direct and warm pool)",
                session_id=req.session_id,
                total_connections=len(connections),
                connection_types=[c.connection_type.value for c in connections],
            )
            raise HTTPException(
                status_code=400,
                detail="No runner connected. Please ensure Studio is open with a browser session before executing AI objectives.",
            )

    logger.info(
        "[RUN_AGENT] Runner connected",
        session_id=req.session_id,
        control_connections=len(control_connections),
        via_warm_pool=not any(hasattr(c, "process_id") for c in control_connections),
    )

    # Set up handler for runner responses via router
    async def handle_runner_message(message: Dict[str, Any]) -> None:
        # The router sends us the full message, check for command responses
        logger.info(
            "[RUN_AGENT DEBUG] ✅ HANDLER CALLED! Received control message",
            session_id=req.session_id,
            msg_event=message.get("event"),
            msg_type=message.get("type"),
            msg_id=message.get("id"),
            msg_keys=list(message.keys()),
            has_data=bool(message.get("data")),
            has_payload=bool(message.get("payload")),
        )
        if (
            message.get("event") == "command_status"
            or message.get("type") == "command_status"
        ):
            logger.info(
                "[RUN_AGENT DEBUG] Processing command_status message",
                message_id=message.get("id"),
                verb=message.get("verb"),
                status=message.get("status"),
            )
            # For command_status events, the response data is at the top level
            # Pass the entire message since it contains id, status, store, etc.
            runner_proxy.handle_runner_response(message)
        elif message.get("event") == "runner_command_response":
            logger.info("[RUN_AGENT DEBUG] Processing runner_command_response message")
            # Handle wrapped command responses
            if message.get("payload"):
                runner_proxy.handle_runner_response(message["payload"])

    # Register handler with router for control channel messages
    logger.info("[RUN_AGENT] Registering control channel handler")
    await router.register_handler(
        req.session_id, ConnectionType.CONTROL, handle_runner_message
    )
    logger.info(
        "[RUN_AGENT DEBUG] Handler registration completed",
        session_id=req.session_id,
        connection_type=ConnectionType.CONTROL.value,
    )

    # Test the handler by sending a test message to ourselves
    logger.info("[RUN_AGENT DEBUG] Sending test ping to verify handler works")
    test_message = {
        "type": "test_ping",
        "event": "test_ping",
        "id": f"test-{uuid.uuid4()}",
        "timestamp": datetime.utcnow().isoformat(),
    }
    await router.send_message(
        req.session_id,
        ConnectionType.CONTROL,
        test_message,
        MessagePriority.HIGH,
    )

    # Add a small delay to ensure handler is fully registered
    await asyncio.sleep(0.1)
    logger.info("[RUN_AGENT DEBUG] Test ping sent, handler should have received it")

    try:
        # Send initial status to UI
        logger.info("[RUN_AGENT] Sending initial status to UI")
        await router.send_message(
            req.session_id,
            ConnectionType.STEPS,
            {
                "event": "ai_nl_started",
                "data": {
                    "objective": req.objective,
                    "current_url": req.current_url,
                    "job_id": job_id,
                },
            },
            MessagePriority.HIGH,
        )

        # Initialize the agent
        # TRACE: Step 7 - Creating TestGeneratorAgent
        logger.info(
            "🔍 [AI_NL_TRACE] Step 7: Creating TestGeneratorAgent",
            base_url=req.current_url,
            objective=req.objective,
            objective_length=len(req.objective),
            full_objective=req.objective,
            has_screenshot=bool(req.screenshot_base64),
            has_dom=bool(req.dom_snapshot),
            session_id=req.session_id,
            job_id=job_id,
            timeout_seconds=timeout_seconds,
        )

        agent = TestGeneratorAgent(
            job_id=job_id,
            goal=req.objective,
            base_url=req.current_url,
            runner_ws=runner_proxy,
            ui_ws=ui_collector,
            mode=AgentMode.AI_NL_EXECUTION,
        )

        # Run the agent with timeout
        logger.info(
            f"[RUN_AGENT] Running agent.run() with timeout of {timeout_seconds}s"
        )
        logger.info(
            f"[RUN_AGENT] Current pending commands before agent.run(): {list(runner_proxy._command_futures.keys())}"
        )

        try:
            result: AgentResult = await asyncio.wait_for(
                agent.run(), timeout=timeout_seconds
            )
        except asyncio.TimeoutError:
            logger.error(
                f"[RUN_AGENT] Agent execution timed out after {timeout_seconds}s"
            )
            logger.error(
                f"[RUN_AGENT] Pending commands at timeout: {list(runner_proxy._command_futures.keys())}"
            )

            # Send timeout result substep to UI
            timeout_substep = {
                "id": f"{req.step_id}_result" if req.step_id else f"{job_id}_result",
                "type": "result",
                "content": f"Execution timed out after {timeout_seconds} seconds",
                "status": "failed",
                "timestamp": datetime.utcnow().isoformat(),
                "metadata": {
                    "error": f"Timeout after {timeout_seconds}s",
                    "type": "timeout",
                },
            }

            await ui_collector.send_json(
                {
                    "event": "agent_message",
                    "data": {
                        "type": "result",
                        "content": timeout_substep["content"],
                        "id": timeout_substep["id"],
                        "timestamp": timeout_substep["timestamp"],
                        "metadata": timeout_substep["metadata"],
                    },
                }
            )

            # Send timeout error to UI
            await router.send_message(
                req.session_id,
                ConnectionType.STEPS,
                {
                    "event": "ai_nl_error",
                    "data": {
                        "error": f"AI execution timed out after {timeout_seconds} seconds",
                        "type": "timeout",
                    },
                },
                MessagePriority.HIGH,
            )
            return ExecuteObjectiveResponse(
                success=False,
                actions=[],
                thinking_process=[],
                substeps=ui_collector.substeps,
                total_cost=0.0,
                error=f"Execution timed out after {timeout_seconds} seconds",
            )

        logger.info(
            "[RUN_AGENT] Agent.run() completed successfully!",
            success=result.success,
            has_test=bool(result.test),
            test_steps=len(result.test.steps)
            if result.test and result.test.steps
            else 0,
            error=result.error,
            iterations=len(result.iteration_history),
            pending_commands=list(runner_proxy._command_futures.keys()),
            # Log details about test steps if available
            test_step_types=[
                step.get("type")
                for step in (
                    result.test.steps if result.test and result.test.steps else []
                )
            ],
            test_step_details=[
                {
                    "index": i,
                    "type": step.get("type"),
                    "title": step.get("title", ""),
                    "targetDescription": step.get("targetDescription", ""),
                }
                for i, step in enumerate(
                    result.test.steps if result.test and result.test.steps else []
                )
            ],
            objective=req.objective,
        )

        # Extract test_step actions only (not exploration actions)
        actions = []
        if result.test and result.test.steps:
            logger.info(
                f"[RUN_AGENT] Processing {len(result.test.steps)} test steps for action extraction",
                objective=req.objective,
                test_step_count=len(result.test.steps),
            )
            for i, step in enumerate(result.test.steps):
                logger.debug(
                    f"[RUN_AGENT] Processing step {i}",
                    step_index=i,
                    step_type=step.get("type") if isinstance(step, dict) else None,
                    step_title=step.get("title") if isinstance(step, dict) else None,
                    full_step=step,
                )
                if isinstance(step, dict) and step.get("type") != "BUG_REPORT":
                    # Convert step format to action format
                    # Extract all fields except 'type' as args
                    step_type = step.get("type", "")
                    args = {k: v for k, v in step.items() if k not in ["type"]}

                    action = {
                        "verb": step_type,
                        "args": args,
                        "reasoning": step.get("title", ""),
                        "confidence": 0.9,
                    }
                    actions.append(action)
                    logger.info(
                        f"[RUN_AGENT] Added action {i+1}/{len(result.test.steps)}",
                        action_index=i,
                        verb=step_type,
                        action=action,
                        total_actions_so_far=len(actions),
                    )
        else:
            logger.warning(
                "[RUN_AGENT] No test steps found in result",
                has_test=bool(result.test),
                test_is_none=result.test is None,
                test_steps_is_none=result.test.steps is None if result.test else True,
                test_steps_empty=len(result.test.steps) == 0
                if result.test and result.test.steps
                else True,
            )

        # Send final result substep to UI
        final_status = "completed" if result.success else "failed"
        result_content = (
            f"Objective completed successfully with {len(actions)} actions"
            if result.success
            else f"Objective failed: {result.error or 'Unknown error'}"
        )

        result_substep = {
            "id": f"{req.step_id}_result" if req.step_id else f"{job_id}_result",
            "type": "result",
            "content": result_content,
            "status": final_status,
            "timestamp": datetime.utcnow().isoformat(),
            "metadata": {
                "actions_count": len(actions),
                "success": result.success,
                "error": result.error,
            },
        }

        # Send the result substep via UISubstepCollector
        await ui_collector.send_json(
            {
                "event": "agent_message",
                "data": {
                    "type": "result",
                    "content": result_content,
                    "id": result_substep["id"],
                    "timestamp": result_substep["timestamp"],
                    "metadata": result_substep["metadata"],
                },
            }
        )

        logger.info(
            "[RUN_AGENT] Sent final result substep",
            substep_id=result_substep["id"],
            status=final_status,
            success=result.success,
        )

        # Build response
        logger.info(
            "[RUN_AGENT] Building final response",
            action_count=len(actions),
            action_verbs=[a.get("verb") for a in actions],
            result_success=result.success,
            result_error=result.error,
            substep_count=len(ui_collector.substeps),
            objective=req.objective,
            expected_reload="reload" in req.objective.lower()
            or "refresh" in req.objective.lower(),
            has_reload_action=any(a.get("verb") == "RELOAD" for a in actions),
        )

        response = ExecuteObjectiveResponse(
            success=result.success,
            actions=actions,
            thinking_process=[
                iteration.get("thinking", "")
                for iteration in result.iteration_history
                if iteration.get("thinking")
            ],
            substeps=ui_collector.substeps,
            total_cost=0.0,  # TODO: Calculate from agent result
            error=result.error,
        )

        logger.info(
            "[RUN_AGENT] Response built successfully",
            response_success=response.success,
            response_action_count=len(response.actions),
            response_error=response.error,
            response_substep_count=len(response.substeps),
            response_action_details=[
                {
                    "index": i,
                    "verb": a.get("verb") if isinstance(a, dict) else a.verb,
                    "args_keys": list(a.get("args", {}).keys())
                    if isinstance(a, dict)
                    else list(a.args.keys())
                    if a.args
                    else [],
                    "reasoning": a.get("reasoning", "")
                    if isinstance(a, dict)
                    else a.reasoning,
                }
                for i, a in enumerate(response.actions)
            ],
        )

        # Send completion status to UI
        logger.info("[RUN_AGENT] Sending completion status to UI")
        await router.send_message(
            req.session_id,
            ConnectionType.STEPS,
            {
                "event": "ai_nl_completed",
                "data": {
                    "success": result.success,
                    "actions_count": len(actions),
                    "error": result.error,
                    "total_substeps": len(ui_collector.substeps),
                },
            },
            MessagePriority.HIGH,
        )

        logger.info(
            "[RUN_AGENT] Returning response",
            success=response.success,
            actions_count=len(response.actions),
            error=response.error,
        )

        return response

    except Exception as e:
        import traceback

        error_trace = traceback.format_exc()
        logger.error(
            "[RUN_AGENT] Agent execution failed",
            error=str(e),
            error_type=type(e).__name__,
            session_id=req.session_id,
            objective=req.objective,
            job_id=job_id if "job_id" in locals() else "unknown",
            full_trace=error_trace,
            exc_info=True,
        )

        # Try to send error to UI
        try:
            # Send error result substep first
            if "ui_collector" in locals():
                error_substep = {
                    "id": f"{req.step_id}_result"
                    if req.step_id
                    else f"{job_id if 'job_id' in locals() else 'unknown'}_result",
                    "type": "result",
                    "content": f"Execution failed: {str(e)}",
                    "status": "failed",
                    "timestamp": datetime.utcnow().isoformat(),
                    "metadata": {
                        "error": str(e),
                        "error_type": type(e).__name__,
                    },
                }

                await ui_collector.send_json(
                    {
                        "event": "agent_message",
                        "data": {
                            "type": "result",
                            "content": error_substep["content"],
                            "id": error_substep["id"],
                            "timestamp": error_substep["timestamp"],
                            "metadata": error_substep["metadata"],
                        },
                    }
                )

            await router.send_message(
                req.session_id,
                ConnectionType.STEPS,
                {
                    "event": "ai_nl_error",
                    "data": {
                        "error": str(e),
                        "type": "exception",
                        "error_type": type(e).__name__,
                        "objective": req.objective,
                    },
                },
                MessagePriority.HIGH,
            )
        except Exception as send_error:
            logger.error(f"[RUN_AGENT] Failed to send error to UI: {send_error}")

        raise HTTPException(
            status_code=500, detail=f"Agent execution failed: {str(e)}"
        ) from e
    finally:
        logger.info("[RUN_AGENT] Starting cleanup")
        # CRITICAL: Wait for ALL pending commands to complete before unregistering handler
        # This prevents the race condition where responses arrive after handler is gone
        logger.info(
            f"[RUN_AGENT] Waiting for {len(runner_proxy._command_futures)} pending commands"
        )

        # Give extra time for pending commands to complete
        max_wait_time = 30.0  # Maximum time to wait for pending commands
        start_time = asyncio.get_event_loop().time()

        while (
            runner_proxy._command_futures
            and (asyncio.get_event_loop().time() - start_time) < max_wait_time
        ):
            logger.info(
                f"[RUN_AGENT] Still waiting for {len(runner_proxy._command_futures)} pending commands: {list(runner_proxy._command_futures.keys())}"
            )
            await asyncio.sleep(0.5)

        if runner_proxy._command_futures:
            logger.warning(
                f"[RUN_AGENT] Timed out waiting for commands, {len(runner_proxy._command_futures)} still pending"
            )

        # Now close the proxy and wait for any final cleanup
        await runner_proxy.close(wait_for_pending=True, timeout=10.0)

        # Only unregister handler after all commands are processed
        await router.unregister_handler(
            req.session_id, ConnectionType.CONTROL, handle_runner_message
        )
        logger.info("[RUN_AGENT] Cleanup completed")
