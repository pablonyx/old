"""Flow executor that runs flows with different personas."""

import asyncio
import hashlib
import time
from datetime import datetime
from typing import Any, Dict, List
from uuid import UUID

import structlog
from sqlalchemy.orm import Session

from backend.app.container_manager import start_runner, stop_runner
from backend.app.core import settings
from backend.app.features.user_qa_swarm.models import (
    FlowRun,
    FlowRunStatus,
    PersonaType,
)
from backend.app.features.user_qa_swarm.personas import get_persona_config
from backend.app.features.user_qa_synth.models import UserFlow
from backend.app.features.worker.service import (
    _lease_idle_sync,
    _release_to_idle,
    _release_to_idle_sync,
)

logger = structlog.get_logger(__name__)


class FlowExecutor:
    """Executes user flows with specific personas."""

    def __init__(self) -> None:
        self.max_retry_attempts = 5
        self.base_retry_delay = 2  # seconds

    async def execute_flow(
        self,
        flow: UserFlow,
        persona: PersonaType,
        flow_run_id: UUID,
        db: Session,
    ) -> Dict[str, Any]:
        """Execute a single flow with a specific persona."""
        # Check if flow has natural language description and no steps
        if flow.description and (not flow.steps_json or len(flow.steps_json) == 0):
            return await self._execute_nl_flow(flow, persona, flow_run_id, db)
        else:
            return await self._execute_step_flow(flow, persona, flow_run_id, db)

    async def _execute_step_flow(
        self,
        flow: UserFlow,
        persona: PersonaType,
        flow_run_id: UUID,
        db: Session,
    ) -> Dict[str, Any]:
        """Execute flow using predefined steps."""
        try:
            # Get flow run record
            flow_run = db.query(FlowRun).filter(FlowRun.id == flow_run_id).first()
            if not flow_run:
                raise ValueError(f"Flow run {flow_run_id} not found")

            # Update status
            flow_run.status = FlowRunStatus.RUNNING
            flow_run.started_at = datetime.utcnow()
            db.commit()

            # Get persona config
            persona_config = get_persona_config(persona)

            # Get a runner from the warm pool with retry
            runner = await self._lease_runner_with_retry(flow_run_id)

            try:
                # Initialize metrics
                rage_clicks = 0
                errors = []
                steps_completed = 0
                start_time = time.time()

                # Execute each step
                for i, step in enumerate(flow.steps_json):
                    try:
                        # Add persona-specific delays
                        if step["action"] == "click":
                            await asyncio.sleep(persona_config.click_delay_ms / 1000)
                        elif step["action"] == "type":
                            await asyncio.sleep(persona_config.type_delay_ms / 1000)

                        # Execute step with persona behavior
                        result = await self._execute_step_with_persona(
                            runner, step, persona, persona_config
                        )

                        if result.get("success"):
                            steps_completed += 1
                        else:
                            # Record error
                            errors.append(
                                {
                                    "step": i,
                                    "error": result.get("error", "Unknown error"),
                                    "timestamp": time.time(),
                                }
                            )

                            # Check if persona would retry
                            if persona == PersonaType.SPEED_DEMON:
                                # Speed demon rage clicks
                                rage_clicks += 3
                                for _ in range(3):
                                    await asyncio.sleep(0.05)
                                    await self._execute_step_with_persona(
                                        runner, step, persona, persona_config
                                    )

                            # Chaos user might continue anyway
                            if persona != PersonaType.CHAOS_USER:
                                # Other personas might stop on error
                                if (
                                    len(errors) / (i + 1)
                                    > persona_config.error_tolerance
                                ):
                                    break

                        # Stream progress
                        await self._stream_progress(
                            flow_run_id,
                            {
                                "step": i + 1,
                                "total_steps": len(flow.steps_json),
                                "success": result.get("success", False),
                                "persona": persona.value,
                            },
                        )

                    except Exception as e:
                        logger.error(f"Error executing step {i}: {e}")
                        errors.append(
                            {
                                "step": i,
                                "error": str(e),
                                "timestamp": time.time(),
                            }
                        )

                # Calculate duration
                duration_ms = int((time.time() - start_time) * 1000)

                # Update flow run with results
                flow_run.status = (
                    FlowRunStatus.COMPLETED if not errors else FlowRunStatus.FAILED
                )
                flow_run.ended_at = datetime.utcnow()
                flow_run.duration_ms = duration_ms
                flow_run.steps_completed = steps_completed
                flow_run.rage_click_count = rage_clicks
                flow_run.error_count = len(errors)

                if errors:
                    flow_run.first_error_step = errors[0]["step"]
                    flow_run.first_error_message = errors[0]["error"]

                db.commit()

                # Check for bugs
                if errors:
                    await self._report_bugs(flow, persona, errors, runner)

                return {
                    "flow_run_id": str(flow_run_id),
                    "status": flow_run.status.value,
                    "duration_ms": duration_ms,
                    "steps_completed": steps_completed,
                    "errors": errors,
                    "rage_clicks": rage_clicks,
                }

            finally:
                # Clean up runner
                if settings.LOCAL_DEV:
                    # Stop the runner container in local dev
                    logger.info(f"Stopping runner container for flow run {flow_run_id}")
                    # Extract the metadata for stop_runner
                    meta = {
                        "sessionId": runner.get("sessionId"),
                        "container_id": runner.get("container_id"),
                    }
                    await stop_runner(meta)
                else:
                    # Return runner to pool in production
                    await _release_to_idle(runner)

        except Exception as e:
            logger.error(f"Flow execution failed: {e}")

            # Update flow run as failed
            flow_run.status = FlowRunStatus.FAILED
            flow_run.ended_at = datetime.utcnow()
            flow_run.first_error_message = str(e)
            db.commit()

            raise

    async def _execute_step_with_persona(
        self,
        runner: Dict[str, Any],
        step: Dict[str, Any],
        persona: PersonaType,
        persona_config: Any,
    ) -> Dict[str, Any]:
        """Execute a single step with persona-specific behavior."""
        # Add persona modifications
        modified_step = step.copy()

        if persona == PersonaType.MOBILE_THUMB:
            # Add slight offset to clicks
            if step["action"] == "click" and "selector" in step:
                # This would need runner support for offset clicks
                modified_step["click_offset"] = {"x": 5, "y": 5}

        elif persona == PersonaType.CHAOS_USER:
            # Chaos user might do random things
            import random

            if random.random() < 0.1:
                # 10% chance to refresh page
                await runner["execute"]({"action": "refresh"})
            elif random.random() < 0.05:
                # 5% chance to go back
                await runner["execute"]({"action": "back"})

        # Execute the step
        result: Dict[str, Any] = await runner["execute"](modified_step)

        return result

    async def _lease_runner_with_retry(self, flow_run_id: UUID) -> Dict[str, Any]:
        """Lease a runner with exponential backoff retry."""
        # For local development, skip warm pool and start fresh runner
        if settings.LOCAL_DEV:
            logger.info(
                "LOCAL_DEV mode: Starting fresh runner instead of using warm pool"
            )
            return await self._start_fresh_runner(flow_run_id)

        for attempt in range(self.max_retry_attempts):
            try:
                # Use sync version to avoid event loop conflicts in Celery
                runner: Dict[str, Any] = await asyncio.get_event_loop().run_in_executor(
                    None, _lease_idle_sync
                )
                if runner:
                    return runner
            except Exception as e:
                logger.warning(
                    f"Failed to lease runner for flow run {flow_run_id}, "
                    f"attempt {attempt + 1}/{self.max_retry_attempts}: {e}"
                )

            if attempt < self.max_retry_attempts - 1:
                # Exponential backoff with jitter
                delay = self.base_retry_delay * (2**attempt) + (
                    asyncio.get_event_loop().time() % 1
                )
                logger.info(f"Retrying in {delay:.1f} seconds...")

                # Stream pool exhausted status
                await self._stream_progress(
                    flow_run_id,
                    {
                        "step": 0,
                        "total_steps": 0,
                        "success": False,
                        "persona": "unknown",
                        "message": f"Waiting for available runner (attempt {attempt + 1}/{self.max_retry_attempts})",
                    },
                )

                await asyncio.sleep(delay)

        # All retries failed
        raise RuntimeError(
            f"Failed to lease runner after {self.max_retry_attempts} attempts. "
            "Runner pool may be exhausted."
        )

    async def _start_fresh_runner(self, flow_run_id: UUID) -> Dict[str, Any]:
        """Start a fresh runner container for local development."""
        try:
            session_id = str(flow_run_id)

            # Start a new runner container
            meta = await start_runner(
                session_id,
                env_vars={},  # Add any needed env vars here
                headless_mode=True,  # Always headless for swarm execution
            )

            logger.info(f"Started fresh runner for flow run {flow_run_id}")

            # For local dev, create a simple mock runner object
            # In production, this would use WebSocket communication
            runner = {
                "sessionId": meta["sessionId"],
                "container_id": meta.get("container_id"),
                "current_url": "about:blank",
                "execute": self._create_mock_execute(session_id),
            }

            return runner
        except Exception as e:
            logger.error(f"Failed to start fresh runner: {e}")
            raise RuntimeError(f"Could not start runner: {e}") from e

    def _create_mock_execute(self, session_id: str) -> Any:
        """Create a mock execute function for local development."""

        async def mock_execute(step: Dict[str, Any]) -> Dict[str, Any]:
            logger.warning(f"Mock execution of step: {step.get('action', 'unknown')}")
            # Return success for navigation, failure for others
            if step.get("action") == "navigate":
                return {"success": True}
            return {
                "success": False,
                "error": "Mock runner - WebSocket implementation needed",
            }

        return mock_execute

    async def _stream_progress(self, flow_run_id: UUID, data: Dict[str, Any]) -> None:
        """Stream execution progress via Redis pub/sub."""
        # Use sync Redis client to avoid event loop issues
        from backend.app.db.redis import sync_redis_client as sync_redis

        message = {
            "flow_run_id": str(flow_run_id),
            "timestamp": time.time(),
            **data,
        }

        sync_redis.publish(
            f"flow_run:progress:{flow_run_id}",
            str(message),
        )
        sync_redis.close()

    async def _report_bugs(
        self,
        flow: UserFlow,
        persona: PersonaType,
        errors: List[Dict[str, Any]],
        runner: Dict[str, Any],
    ) -> None:
        """Report bugs found during execution."""
        from backend.app.core.db import SessionLocal
        from backend.app.features.swarm.models import BugReport, BugSeverityEnum

        with SessionLocal() as db:
            for error in errors:
                # Generate bug signature
                current_url = runner.get("current_url", "unknown")
                bug_hash = hashlib.sha256(
                    f"{current_url}:{error['error']}:{error['step']}".encode()
                ).hexdigest()[
                    :64
                ]  # Limit hash length for DB storage

                # Check if bug already exists in database
                existing_bug = (
                    db.query(BugReport)
                    .filter(
                        BugReport.url == runner.get("current_url", "unknown"),
                        BugReport.description.like(f"%{error['error'][:50]}%"),
                    )
                    .first()
                )

                if existing_bug:
                    # Update occurrence count in Redis cache using sync client
                    from backend.app.db.redis import sync_redis_client as sync_redis

                    sync_redis.incr(f"bug:count:{bug_hash}")
                    continue

                # Create new bug report
                bug_report = BugReport(
                    swarm_job_id=flow.scout_run.organization.swarm_jobs[0].id
                    if flow.scout_run.organization.swarm_jobs
                    else None,
                    agent_name=f"{persona.value}_agent",
                    url=runner.get("current_url", "unknown"),
                    description=f"Error at step {error['step']}: {error['error']}",
                    severity=BugSeverityEnum(self._calculate_severity(error, persona)),
                    reproduction_steps=[
                        f"Navigate to {flow.steps_json[0].get('url', 'start page')}"
                        if flow.steps_json
                        else "Start from entry URL",
                        *[
                            f"Step {i+1}: {step.get('action', 'unknown')} on {step.get('target', 'element')}"
                            for i, step in enumerate(flow.steps_json[: error["step"]])
                        ],
                    ],
                )

                db.add(bug_report)
                db.commit()

                # Cache in Redis for fast deduplication using sync client
                from backend.app.db.redis import sync_redis_client as sync_redis

                sync_redis.setex(
                    f"bug:reported:{bug_hash}", 86400, str(bug_report.id)
                )  # 24h TTL

                # Publish bug report event
                bug_data = {
                    "id": str(bug_report.id),
                    "hash": bug_hash,
                    "flow_id": str(flow.id),
                    "flow_title": flow.title,
                    "persona": persona.value,
                    "url": bug_report.url,
                    "step_index": error["step"],
                    "error_message": error["error"],
                    "timestamp": error["timestamp"],
                    "severity": bug_report.severity.value,
                }

                # Publish to sharded channel by swarm job
                channel = (
                    f"bugs:new:{flow.scout_run.id}"
                    if flow.scout_run
                    else "bugs:new:default"
                )
                sync_redis.publish(channel, str(bug_data))
                sync_redis.close()

                logger.info(f"Reported new bug: {bug_hash}")

    def _calculate_severity(self, error: Dict[str, Any], persona: PersonaType) -> str:
        """Calculate bug severity based on error and persona."""
        # If careful reader hits an error, it's likely more severe
        if persona == PersonaType.CAREFUL_READER:
            return "high"

        # Console errors are usually high severity
        if "console error" in error.get("error", "").lower():
            return "high"

        # Network errors might be medium
        if "network" in error.get("error", "").lower():
            return "medium"

        # Default to low
        return "low"

    async def _execute_nl_flow(
        self,
        flow: UserFlow,
        persona: PersonaType,
        flow_run_id: UUID,
        db: Session,
    ) -> Dict[str, Any]:
        """Execute flow using natural language description."""
        flow_run = db.query(FlowRun).filter(FlowRun.id == flow_run_id).first()
        if not flow_run:
            raise ValueError(f"Flow run {flow_run_id} not found")

        runner_ws = None
        runner_meta = None
        try:
            # Update status
            flow_run.status = FlowRunStatus.RUNNING
            flow_run.started_at = datetime.utcnow()
            db.commit()

            # Get runner from warm pool or start fresh
            runner = await self._lease_runner_with_retry(flow_run_id)
            runner_meta = runner  # Save for cleanup

            # Get persona configuration
            get_persona_config(persona)

            # Create persona context
            persona_contexts = {
                PersonaType.SPEED_DEMON: "Execute all actions as quickly as possible without waiting for animations or transitions.",
                PersonaType.CAREFUL_READER: "Read all content carefully and verify each step thoroughly before proceeding.",
                PersonaType.CHAOS_USER: "Be unpredictable. Sometimes refresh the page, go back, or try unexpected actions.",
                PersonaType.MOBILE_THUMB: "Simulate mobile user behavior with less precise interactions.",
            }
            persona_context = persona_contexts.get(persona, "")

            # Determine how to connect to runner
            if settings.LOCAL_DEV:
                # For local dev, construct WebSocket URL for runner-v2
                # Check if runner metadata has WebSocket info
                if "ws_url" in runner:
                    ws_url = runner["ws_url"]
                elif "devToolsUrl" in runner:
                    # Extract port from devToolsUrl
                    import re

                    port_match = re.search(r":(\d+)/", runner["devToolsUrl"])
                    if port_match:
                        port = port_match.group(1)
                        ws_url = f"ws://localhost:{port}"
                    else:
                        ws_url = "ws://localhost:9222"
                elif "host" in runner and "port" in runner:
                    ws_url = f"ws://{runner['host']}:{runner['port']}"
                else:
                    # Default to localhost:9222 for runner-v2
                    ws_url = "ws://localhost:9222"
                logger.info(f"Local dev mode: Connecting to runner at {ws_url}")
            else:
                # For production, use RunnerWSProxy to communicate through registry/router
                session_id = runner.get("sessionId")
                if not session_id:
                    raise RuntimeError("Runner metadata missing sessionId")

                # Import here to avoid circular imports
                from backend.app.features.user_qa_scout.tasks import RunnerWSProxy

                runner_ws = RunnerWSProxy(session_id)
                ws_url = None  # Not used when runner_ws is provided
                logger.info(
                    f"Production mode: Using RunnerWSProxy for session {session_id}"
                )

            # Check for auth module configuration
            auth_module_id = None
            auth_variables = {}
            authenticated_context = None

            # Check in flow's scout_run metadata if it has auth module config
            if flow.scout_run and flow.scout_run.run_metadata:
                auth_module_id = flow.scout_run.run_metadata.get("auth_module_id")
                auth_variables = flow.scout_run.run_metadata.get("auth_variables", {})

            # Execute auth module if configured
            if auth_module_id:
                logger.info(
                    f"Executing auth module {auth_module_id} for flow run {flow_run_id}"
                )

                # Get auth module test case
                from backend.app.features.tests.models import TestCase

                auth_module = (
                    db.query(TestCase)
                    .filter(
                        TestCase.id == auth_module_id, TestCase.is_auth_module is True
                    )
                    .first()
                )

                if not auth_module:
                    logger.warning(f"Auth module {auth_module_id} not found")
                else:
                    # Get the latest version's steps
                    if auth_module.versions:
                        auth_steps = auth_module.versions[0].steps_json

                        # Execute auth steps
                        if runner_ws:
                            # Production: Use proxy
                            for step in auth_steps:
                                await runner_ws.send_json(
                                    {
                                        "cmd": {
                                            "type": step.get("type"),
                                            "id": f"auth_{step.get('id', 'unknown')}",
                                            **{
                                                k: v
                                                for k, v in step.items()
                                                if k not in ["type", "id"]
                                            },
                                        }
                                    }
                                )
                                # Wait for response
                                response = await runner_ws.receive_json()
                                if not response.get("success", False):
                                    logger.error(
                                        f"Auth step failed: {response.get('error')}"
                                    )
                                    raise RuntimeError(
                                        f"Auth module execution failed: {response.get('error')}"
                                    )
                        else:
                            # Local dev: Connect directly to execute auth
                            import websockets

                            from backend.app.tasks.nl_executor_wrapper import (
                                RunnerV2WebSocketWrapper,
                            )

                            auth_ws = await websockets.connect(ws_url)
                            auth_runner = RunnerV2WebSocketWrapper(auth_ws)

                            try:
                                for step in auth_steps:
                                    await auth_runner.send_json(
                                        {
                                            "cmd": {
                                                "type": step.get("type"),
                                                "id": f"auth_{step.get('id', 'unknown')}",
                                                **{
                                                    k: v
                                                    for k, v in step.items()
                                                    if k not in ["type", "id"]
                                                },
                                            }
                                        }
                                    )
                                    response = await auth_runner.receive_json()
                                    if not response.get("success", False):
                                        logger.error(
                                            f"Auth step failed: {response.get('error')}"
                                        )
                                        raise RuntimeError(
                                            f"Auth module execution failed: {response.get('error')}"
                                        )
                            finally:
                                await auth_ws.close()

                        authenticated_context = {"has_auth": True}
                        logger.info(
                            f"Auth module {auth_module_id} executed successfully"
                        )

            # Execute using simple NL executor
            from backend.app.features.user_qa_swarm.nl_swarm_executor import (
                SwarmNLExecutor,
            )

            executor = SwarmNLExecutor()

            start_time = time.time()

            # Pass either ws_url or runner_ws based on environment
            if runner_ws:
                # Modify SwarmNLExecutor to accept runner_ws parameter
                result = await executor.execute(
                    description=flow.description,
                    ws_url="",  # Dummy value when using runner_ws
                    runner_ws=runner_ws,
                    base_url=flow.url_path or "",
                    persona_context=persona_context,
                    authenticated_context=authenticated_context,
                    variables=auth_variables,
                )
            else:
                result = await executor.execute(
                    description=flow.description,
                    ws_url=ws_url,
                    base_url=flow.url_path or "",
                    persona_context=persona_context,
                    authenticated_context=authenticated_context,
                    variables=auth_variables,
                )

            duration_ms = int((time.time() - start_time) * 1000)

            # Update flow run
            flow_run.status = (
                FlowRunStatus.COMPLETED if result["success"] else FlowRunStatus.FAILED
            )
            flow_run.ended_at = datetime.utcnow()
            flow_run.duration_ms = duration_ms
            flow_run.steps_completed = result["steps_executed"]
            flow_run.error_count = len(result["errors"])

            if result["errors"]:
                flow_run.first_error_step = result["errors"][0]["step"]
                flow_run.first_error_message = result["errors"][0]["error"]

            db.commit()

            # Report bugs if needed
            if result["errors"]:
                mock_runner = {
                    "current_url": result.get("final_url", "unknown"),
                    "sessionId": str(flow_run_id),
                }
                await self._report_bugs(flow, persona, result["errors"], mock_runner)

            # Simple progress update (not real-time streaming)
            await self._stream_progress(
                flow_run_id,
                {
                    "step": result["steps_executed"],
                    "total_steps": result["steps_executed"],
                    "success": result["success"],
                    "persona": persona.value,
                    "message": result["summary"],
                },
            )

            return {
                "flow_run_id": str(flow_run_id),
                "status": flow_run.status.value,
                "duration_ms": duration_ms,
                "steps_completed": result["steps_executed"],
                "errors": result["errors"],
                "rage_clicks": 0,  # Not applicable for NL execution
            }

        except Exception as e:
            logger.error(f"NL flow execution failed: {e}")
            flow_run.status = FlowRunStatus.FAILED
            flow_run.ended_at = datetime.utcnow()
            flow_run.first_error_message = str(e)
            db.commit()
            raise
        finally:
            # Clean up WebSocket proxy if used
            if runner_ws:
                await runner_ws.close()

            # Return runner to pool
            if runner_meta:
                if settings.LOCAL_DEV:
                    # In local dev, stop the container
                    logger.info(f"Stopping runner container for flow run {flow_run_id}")
                    meta = {
                        "sessionId": runner_meta.get("sessionId"),
                        "container_id": runner_meta.get("container_id"),
                    }
                    await stop_runner(meta)
                else:
                    # In production, return to warm pool using sync version to avoid event loop issues
                    _release_to_idle_sync(runner_meta)
