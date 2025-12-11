"""Natural Language Test Executor.

This module handles the execution of natural language tests by:
1. Launching a runner container
2. Connecting to the runner via WebSocket
3. Instantiating a TestGeneratorAgent in NL_EXECUTION mode
4. Running the agent with the test description
5. Returning the execution result
"""
import asyncio
import json
import os
from typing import Any, Dict, Optional

import websockets

from backend.app.agents.realtime_proxy import RealTimeUIProxy
from backend.app.agents.schemas import AgentMode
from backend.app.agents.test_generator import TestGeneratorAgent
from backend.app.core.category_logger import get_logger
from backend.app.core.config import settings
from backend.app.core.events.nl_execution import (
    NLExecutionCompletedEvent,
    NLExecutionStartedEvent,
    NLStepCreatedEvent,
)
from backend.app.core.schemas import StepStatus
from backend.app.features.runs.crud import create_step_result
from backend.app.features.runs.models import Run
from backend.app.features.runs.schemas import StepResultCreate
from backend.app.shared.ws_manager import publish_to_run
from backend.app.tasks.nl_executor_wrapper import RunnerV2WebSocketWrapper
from backend.app.tasks.types import NLExecutorResult

logger = get_logger(__name__)

# Constants
RUNNER_CONNECT_TIMEOUT = 30  # seconds
EXECUTION_TIMEOUT = 300  # 5 minutes for agent execution


class NLExecutionError(Exception):
    """Raised when natural language test execution fails."""

    pass


async def create_nl_step_result(
    run_id: str,
    step_data: Dict[str, Any],
    agent_reasoning: str,
    iteration: int,
    order: int,
) -> None:
    """Create a step result in real-time during NL execution.

    Args:
        run_id: The run ID
        step_data: The step data from the agent
        agent_reasoning: The agent's reasoning for this step
        iteration: The iteration number when step was created
        order: The order of the step in the sequence
    """
    try:
        # Generate step ID
        step_id = f"{run_id}_nl_step_{order}_{iteration}"

        # Create step result in database with RUNNING status
        step_result = StepResultCreate(
            run_id=run_id,
            action_id=step_id,  # Use action_id instead of step_id
            status=StepStatus.RUNNING,
            description=step_data.get("title", "")
            or f"{step_data.get('type', 'Unknown')} step",
            # Store agent reasoning in dedicated field
            agent_reasoning=agent_reasoning,
            is_nl_generated=True,
            iteration_number=iteration,
            # Keep step data in error_details for backward compatibility
            error_details={
                "step_data": step_data,
                "targetDescription": step_data.get("targetDescription", ""),
            },
            order=order,
        )

        # Create in database
        from backend.app.db.session import SessionLocal

        with SessionLocal() as db:
            create_step_result(db, step_result)

        # Publish step created event
        event = NLStepCreatedEvent(
            run_id=run_id,
            step_id=step_id,
            step_type=step_data.get("type", ""),
            step_data=step_data,
            agent_reasoning=agent_reasoning,
            iteration=iteration,
            order=order,
        )

        await publish_to_run(run_id, event.model_dump())

        logger.info(
            f"Created NL step result in real-time - run_id: {run_id}, step_id: {step_id}, "
            f"step_type: {step_data.get('type')}, order: {order}"
        )

    except Exception as e:
        logger.error(
            f"Failed to create NL step result - run_id: {run_id}, error: {str(e)}",
            exc_info=True,
        )


async def run_nl_test(
    run: Run,
    test_case: Any,  # TestCase model
    ws_url: str,
    has_auth: bool = False,
) -> NLExecutorResult:
    """Execute a natural language test using TestGeneratorAgent.

    Args:
        run: The test run instance
        test_case: The test case with business logic description
        ws_url: WebSocket URL for runner connection
        has_auth: Whether authentication context is required

    Returns:
        Dict with execution results:
        - success: bool indicating if test passed
        - summary: str with execution summary
        - error: Optional[str] with error message if failed
        - steps_executed: int number of steps executed
        - runner_logs: List[str] with agent logs
    """
    # Validate test has description
    if not test_case.business_logic_description:
        return NLExecutorResult(
            success=False,
            summary="Natural language test requires a business logic description",
            error="No test description provided",
            steps_executed=0,
            steps=[],
            iteration_history=[],
            runner_logs=[],
        )

    # Add API key header if needed
    headers = {}
    if has_auth:
        # TODO: Get API key from configuration
        headers["X-Runner-API-Key"] = "runner-api-key"

    # Track execution start time
    start_time = asyncio.get_event_loop().time()

    # Initialize ws variable for exception handlers
    ws: Optional[Any] = None

    try:
        # Publish execution started event
        start_event = NLExecutionStartedEvent(
            run_id=run.id,
            test_id=test_case.id,
            test_description=test_case.business_logic_description,
            base_url=(
                test_case.suite.base_url.url
                if test_case.suite and test_case.suite.base_url
                else None
            ),
        )
        await publish_to_run(run.id, start_event.model_dump())

        # Connect to runner with timeout
        logger.info(f"Connecting to runner at {ws_url} for NL test run {run.id}")
        ws = await asyncio.wait_for(
            websockets.connect(ws_url),
            timeout=RUNNER_CONNECT_TIMEOUT,
        )

        try:
            # Wrap the WebSocket with our protocol converter first
            runner_ws = RunnerV2WebSocketWrapper(ws)

            # The wrapper will handle the handshake message in receive_json

            # Create agent in NL_EXECUTION mode
            # Use RealTimeUIProxy instead of SimpleUIWS
            ui_ws = RealTimeUIProxy(run.id)

            agent = TestGeneratorAgent(
                job_id=f"nl-exec-{run.id}",
                goal=test_case.business_logic_description,
                base_url=(
                    test_case.suite.base_url.url
                    if test_case.suite and test_case.suite.base_url
                    else ""
                ),
                runner_ws=runner_ws,
                ui_ws=ui_ws,
                authenticated_context={"has_auth": has_auth} if has_auth else None,
                mode=AgentMode.NL_EXECUTION,
            )

            # Execute the test with timeout
            logger.info(f"Starting NL test execution for run {run.id}")
            result = await asyncio.wait_for(agent.run(), timeout=EXECUTION_TIMEOUT)

            # Extract result data from AgentResult object
            success = result.success
            error = result.error
            steps_executed = result.steps_generated

            # Extract the actual steps executed by the agent
            executed_steps = []
            step_order = 0

            # For NL_EXECUTION mode, we need to convert exploration actions to steps
            if hasattr(result, "iteration_history") and result.iteration_history:
                logger.info(
                    f"Converting exploration actions to steps for NL test run {run.id}"
                )

                for iteration in result.iteration_history:
                    if (
                        isinstance(iteration, dict)
                        and "exploration_actions" in iteration
                    ):
                        for action in iteration["exploration_actions"]:
                            tool_name = action.get("tool", "")
                            tool_input = action.get("input", {})
                            tool_result = action.get("result", {})

                            # Skip non-action tools
                            if tool_name in [
                                "exploration.get_page_info",
                                "exploration.screenshot",
                                "exploration.get_page_text",
                                "exploration.get_clickable_elements",
                                "exploration.find_elements",
                            ]:
                                continue

                            # Convert exploration tool to step type
                            step_type = None
                            if tool_name == "exploration.navigate":
                                step_type = "NAVIGATE"
                            elif tool_name == "exploration.click":
                                step_type = "CLICK"
                            elif tool_name == "exploration.type":
                                step_type = "TYPE"
                            elif tool_name == "exploration.select":
                                step_type = "SELECT"

                            if step_type:
                                step = {
                                    "type": step_type,
                                    "targetDescription": tool_input.get(
                                        "targetDescription", ""
                                    ),
                                    "url": tool_input.get("url", ""),
                                    "text": tool_input.get("text", ""),
                                    "value": tool_input.get("value", ""),
                                    "description": tool_input.get(
                                        "targetDescription", ""
                                    ),
                                    "title": f"{step_type} - {tool_input.get('targetDescription', tool_input.get('url', ''))}",
                                    "success": tool_result.get("success", False),
                                    "agent_reasoning": iteration.get(
                                        "agent_reasoning", ""
                                    ),
                                    "iteration_number": iteration.get(
                                        "iteration_number", 0
                                    ),
                                }
                                executed_steps.append(step)

                                # Create step result in real-time
                                await create_nl_step_result(
                                    run_id=run.id,
                                    step_data=step,
                                    agent_reasoning=iteration.get(
                                        "agent_reasoning", ""
                                    ),
                                    iteration=iteration.get("iteration_number", 0),
                                    order=step_order,
                                )
                                step_order += 1

            # Fallback to test.steps if available
            elif result.test and result.test.steps:
                executed_steps = result.test.steps

            logger.info(f"NL test run {run.id} executed {len(executed_steps)} steps")

            # Try to get the verdict summary from nl_execution_result if available
            if hasattr(agent, "nl_execution_result"):
                summary = agent.nl_execution_result.get(
                    "summary", "Test execution completed"
                )
                # Use the verdict from nl_execution_result if available
                if "success" in agent.nl_execution_result:
                    success = agent.nl_execution_result["success"]
                if (
                    "error" in agent.nl_execution_result
                    and agent.nl_execution_result["error"]
                ):
                    error = agent.nl_execution_result["error"]
            else:
                summary = "Test execution completed"

            runner_logs: list[str] = []

            logger.info(
                f"NL test run {run.id} completed - "
                f"success: {success}, steps: {steps_executed}"
            )

            # Extract iteration history if available
            iteration_history = []
            if hasattr(result, "iteration_history") and result.iteration_history:
                iteration_history = result.iteration_history
                logger.info(
                    f"NL test run {run.id} has {len(iteration_history)} iterations"
                )

            # Calculate execution duration
            duration_ms = int((asyncio.get_event_loop().time() - start_time) * 1000)

            # Publish completion event
            completion_event = NLExecutionCompletedEvent(
                run_id=run.id,
                success=success,
                summary=summary,
                error=error,
                total_steps=len(executed_steps),
                duration_ms=duration_ms,
            )
            await publish_to_run(run.id, completion_event.model_dump())

            return NLExecutorResult(
                success=success,
                summary=summary,
                error=error,
                steps_executed=steps_executed,
                steps=executed_steps,
                iteration_history=iteration_history,
                runner_logs=runner_logs,
            )

        finally:
            # Send SESSION_END command before closing to trigger artifact upload
            try:
                logger.info(f"Sending SESSION_END command for run {run.id}")
                session_end_cmd = {
                    "type": "execute",
                    "payload": {
                        "verb": "SESSION_END",
                        "id": f"session-end-{run.id}",
                        "args": {},
                        "targetTab": 0,
                        "meta": {
                            "userVisibleTitle": "SESSION_END",
                            "compiledFrom": "nl_execution",
                        },
                    },
                }
                if ws:
                    await ws.send(json.dumps(session_end_cmd))

                # Wait a bit for SESSION_END to complete
                await asyncio.sleep(2)
                logger.info(f"SESSION_END command sent for run {run.id}")
            except Exception as e:
                logger.warning(f"Failed to send SESSION_END: {e}")

            # Close the UI proxy to flush any remaining events
            if isinstance(ui_ws, RealTimeUIProxy):
                await ui_ws.close()
            if ws:
                await ws.close()

    except asyncio.TimeoutError as e:
        error_msg = f"Test execution timed out after {EXECUTION_TIMEOUT} seconds"
        logger.error(f"NL test run {run.id} timed out: {e}")

        # Send SESSION_END even on timeout to save partial artifacts
        try:
            if ws and not ws.closed:
                logger.info(f"Sending SESSION_END command for timed out run {run.id}")
                session_end_cmd = {
                    "type": "execute",
                    "payload": {
                        "verb": "SESSION_END",
                        "id": f"session-end-{run.id}",
                        "args": {},
                        "targetTab": 0,
                        "meta": {
                            "userVisibleTitle": "SESSION_END",
                            "compiledFrom": "nl_execution",
                        },
                    },
                }
                if ws:
                    await ws.send(json.dumps(session_end_cmd))
                await asyncio.sleep(2)
        except Exception as session_e:
            logger.warning(f"Failed to send SESSION_END on timeout: {session_e}")

        # Calculate duration and publish error event
        duration_ms = int((asyncio.get_event_loop().time() - start_time) * 1000)
        completion_event = NLExecutionCompletedEvent(
            run_id=run.id,
            success=False,
            summary="Test execution timed out",
            error=error_msg,
            total_steps=0,
            duration_ms=duration_ms,
        )
        await publish_to_run(run.id, completion_event.model_dump())

        return NLExecutorResult(
            success=False,
            summary="Test execution timed out",
            error=error_msg,
            steps_executed=0,
            steps=[],
            iteration_history=[],
            runner_logs=[],
        )

    except Exception as e:
        error_msg = f"Test execution failed: {str(e)}"
        logger.error(f"NL test run {run.id} failed with error: {e}", exc_info=True)

        # Send SESSION_END even on error to save partial artifacts
        try:
            if ws and not ws.closed:
                logger.info(f"Sending SESSION_END command for failed run {run.id}")
                session_end_cmd = {
                    "type": "execute",
                    "payload": {
                        "verb": "SESSION_END",
                        "id": f"session-end-{run.id}",
                        "args": {},
                        "targetTab": 0,
                        "meta": {
                            "userVisibleTitle": "SESSION_END",
                            "compiledFrom": "nl_execution",
                        },
                    },
                }
                if ws:
                    await ws.send(json.dumps(session_end_cmd))
                await asyncio.sleep(2)
        except Exception as session_e:
            logger.warning(f"Failed to send SESSION_END on error: {session_e}")

        # Calculate duration and publish error event
        duration_ms = int((asyncio.get_event_loop().time() - start_time) * 1000)
        completion_event = NLExecutionCompletedEvent(
            run_id=run.id,
            success=False,
            summary="Test execution failed with an error",
            error=error_msg,
            total_steps=0,
            duration_ms=duration_ms,
        )
        await publish_to_run(run.id, completion_event.model_dump())

        return NLExecutorResult(
            success=False,
            summary="Test execution failed with an error",
            error=error_msg,
            steps_executed=0,
            steps=[],
            iteration_history=[],
            runner_logs=[],
        )


async def run_nl_test_with_runner(
    run: Run,
    test_case: Any,  # TestCase model
    run_id: str,
    base_url: Optional[str] = None,
    has_auth: bool = False,
) -> NLExecutorResult:
    """Execute a natural language test by launching a runner and using TestGeneratorAgent.

    Args:
        run: The test run instance
        test_case: The test case with business logic description
        run_id: The run ID for tracking
        base_url: Base URL for the test
        has_auth: Whether authentication context is required

    Returns:
        Dict with execution results
    """
    import docker

    # Import runner launcher based on environment
    if settings.LOCAL_DEV:
        if settings.RUNNER_VERSION == "v2":
            pass
        else:
            pass
    else:
        if settings.RUNNER_VERSION == "v2":
            pass
        else:
            pass

    # Validate test has description
    if not test_case.business_logic_description:
        return NLExecutorResult(
            success=False,
            summary="Natural language test requires a business logic description",
            error="No test description provided",
            steps_executed=0,
            steps=[],
            iteration_history=[],
            runner_logs=[],
        )

    # Prepare environment for runner
    env_vars = {
        "RUN_ID": run_id,
        "TEST_ID": str(test_case.id),
        "TEST_SLUG": test_case.slug,
        "ORGANIZATION_ID": str(run.organization_id),
        "SESSION_ID": run_id,  # Runner v2 uses SESSION_ID
        "BACKEND_URL": settings.BACKEND_URL
        or "http://localhost:8000",  # Add for video recording
        "HEADLESS": "true",  # Runner v2 uses HEADLESS instead of HEADLESS_MODE
        "HTTP_PORT": "8080",  # HTTP server port that hosts the WebSocket server
        "NL_TEST_MODE": "true",  # Flag for the runner
        "RUNNER_VERSION": "v2",  # Ensure we use v2
        # Don't set CONTROL_WS - we want server mode
        # Don't set WS_PORT - runner-v2 uses HTTP_PORT for WebSocket server
    }

    if base_url:
        env_vars["BASE_URL"] = base_url
        env_vars["START_URL"] = base_url

    logger.info(f"Launching runner for NL test run {run_id}")

    # For runner v2, we need to launch the container and get its WebSocket port
    client = docker.from_env()
    container = None

    # Use the same runner image as configured
    RUNNER_IMAGE = os.getenv("RUNNER_IMAGE", "runner-v2:latest")

    try:
        # Launch runner container with proper port mapping
        # runner-v2 uses HTTP server on port 8080 for WebSocket
        port_bindings = {"8080/tcp": None}  # Random host port for HTTP/WebSocket server

        container = client.containers.run(
            RUNNER_IMAGE,
            detach=True,
            stdin_open=False,  # v2 doesn't need stdin
            tty=False,
            environment=env_vars,
            ports=port_bindings,
        )

        container_id = getattr(container, "id", "unknown")[:12]
        logger.info(f"Runner container {container_id} started for run {run_id}")

        # Wait a moment for container to initialize
        await asyncio.sleep(2)

        # Check container status
        container.reload()
        logger.info(f"Container status: {container.status}")

        # Ensure container is running
        if container.status != "running":
            # Get logs to understand why it's not running
            logs = container.logs(stdout=True, stderr=True).decode(
                "utf-8", errors="ignore"
            )
            logger.error(f"Container not running. Status: {container.status}")
            logger.error(f"Container logs:\n{logs}")
            raise RuntimeError(
                f"Container {container_id} is not running (status: {container.status})"
            )

        # Get container logs to see if there are any startup errors
        startup_logs = container.logs(stdout=True, stderr=True, tail=50).decode(
            "utf-8", errors="ignore"
        )
        if startup_logs:
            logger.info(f"Container startup logs:\n{startup_logs}")

        # Try to get the mapped port with retries
        ws_port = None
        for retry in range(10):  # More retries
            container.reload()
            ports = container.attrs.get("NetworkSettings", {}).get("Ports", {})

            if "8080/tcp" in ports and ports["8080/tcp"] and ports["8080/tcp"][0]:
                ws_port = ports["8080/tcp"][0].get("HostPort")
                if ws_port:
                    logger.info(f"WebSocket port mapped: 8080 -> {ws_port}")
                    break

            logger.warning(
                f"Port mapping not found (attempt {retry + 1}/10). Ports: {ports}"
            )
            if retry < 9:
                await asyncio.sleep(1)

        if not ws_port:
            # Get final container state for debugging
            container.reload()
            logger.error(f"Final container status: {container.status}")
            logger.error(
                f"Final ports: {container.attrs.get('NetworkSettings', {}).get('Ports', {})}"
            )
            raise RuntimeError(
                f"WebSocket port not mapped for container {container_id} after 5 attempts"
            )

        # Wait for runner to be ready - runner-v2 needs more time to start WebSocket server
        logger.info("Waiting for runner to initialize WebSocket server...")
        await asyncio.sleep(5)  # Increased wait time

        # Get container logs to debug
        container.reload()
        logs = container.logs(tail=20).decode("utf-8", errors="ignore")
        logger.info(f"Runner logs after startup:\n{logs}")

        # Connect to the runner's WebSocket
        ws_url = f"ws://localhost:{ws_port}/control"
        logger.info(f"Connecting to runner WebSocket at {ws_url}")

        # Now run the natural language test
        result = await run_nl_test(run, test_case, ws_url, has_auth)

        logger.info(f"NL test run {run_id} completed")

        # Wait a bit more to ensure SESSION_END completes and artifacts are uploaded
        logger.info("Waiting for artifact upload to complete...")
        await asyncio.sleep(5)

        return result

    except Exception as e:
        error_msg = f"Failed to execute NL test: {str(e)}"
        logger.error(f"NL test run {run_id} failed: {e}", exc_info=True)
        return NLExecutorResult(
            success=False,
            summary="Test execution failed",
            error=error_msg,
            steps_executed=0,
            steps=[],
            iteration_history=[],
            runner_logs=[],
        )
    finally:
        # Clean up container
        if container:
            try:
                container_id = getattr(container, "id", "unknown")[:12]
                logger.info(f"Stopping container {container_id}")
                container.stop(timeout=5)
                container.remove(force=True)
                logger.info(f"Container {container_id} removed")
            except Exception as e:
                logger.warning(f"Error cleaning up container: {e}")
