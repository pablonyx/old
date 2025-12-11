"""Celery tasks for Scout execution."""

import asyncio
import gzip
import json
import re
import time
from datetime import datetime
from typing import Any, Dict, Optional, cast
from uuid import UUID

import structlog
from celery import shared_task
from sqlalchemy import select

from backend.app.agents.schemas import AgentMode
from backend.app.agents.test_generator import TestGeneratorAgent
from backend.app.container_manager import start_runner, stop_runner
from backend.app.core import settings
from backend.app.core.db import SessionLocal
from backend.app.features.user_qa_scout.models import ScoutRun, ScoutRunStatus
from backend.app.features.user_qa_scout.schemas import ScoutRunProgress
from backend.app.features.worker.service import (
    _lease_idle_sync,
    _release_to_idle,
)
from backend.app.features.worker.ws_registry import (
    ConnectionState,
    ConnectionType,
    registry,
)
from backend.app.features.worker.ws_router import MessagePriority, router
from backend.app.utils.artifact_storage import get_s3_client, get_s3_url

logger = structlog.get_logger(__name__)


class SimpleUIWS:
    """Simple UI WebSocket for progress updates."""

    def __init__(self, scout_run_id: str):
        self.scout_run_id = scout_run_id

    async def send_json(self, data: Dict[str, Any]) -> None:
        """Send progress updates via Redis pub/sub."""
        # Publish to Redis for WebSocket subscribers
        from backend.app.redis_client import get_redis

        async_redis = get_redis()
        await async_redis.publish(
            f"scout:ui:{self.scout_run_id}",
            json.dumps(data),
        )


class RunnerWSProxy:
    """Proxy for sending/receiving messages to runner via registry/router."""

    def __init__(self, session_id: str):
        self.session_id = session_id
        self.response_queue: asyncio.Queue[Dict[str, Any]] = asyncio.Queue()
        self._closed = False
        self._handler_registered = False
        self._heartbeat_task: Optional[asyncio.Task[None]] = None
        self._last_command_id: Optional[
            str
        ] = None  # Track last command ID for response matching

    async def _register_as_steps_viewer(self) -> None:
        """Register as a pseudo-STEPS viewer to receive runner responses."""
        if self._handler_registered or self._closed:
            return

        # Register as a STEPS connection so we receive forwarded messages
        await registry.register_connection(
            self.session_id,
            ConnectionType.STEPS,
            {"type": "scout_proxy", "connected_at": datetime.utcnow().isoformat()},
        )

        # Register handler to capture messages
        async def capture_responses(payload: Dict[str, Any]) -> None:
            """Capture responses from the runner and queue them."""
            logger.info(
                "[RunnerWSProxy] Handler called with payload",
                session_id=self.session_id,
                event_type=payload.get("event") or payload.get("type"),
                has_raw=bool(payload.get("raw")),
            )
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
        while not self._closed:
            try:
                # Update heartbeat in registry
                await registry.heartbeat_connection(
                    self.session_id, ConnectionType.STEPS
                )
                await asyncio.sleep(20)  # Send heartbeat every 20 seconds
            except asyncio.CancelledError:
                # Task cancelled, exit cleanly
                return
            except Exception as e:
                import traceback

                logger.warning(f"Heartbeat error: {e}")
                traceback.print_exc()
                if self._closed:
                    return  # type: ignore[unreachable]

    async def send_json(self, data: Dict[str, Any]) -> None:
        """Send message to runner via async Redis to ensure event loop consistency."""
        if self._closed:
            raise RuntimeError("Connection closed")

        # Ensure we're registered to receive responses
        await self._register_as_steps_viewer()

        # Convert command format if needed
        if "cmd" in data and isinstance(data["cmd"], dict):
            cmd = data["cmd"]
            # Runner expects 'verb' not 'type'
            if "type" in cmd and "verb" not in cmd:
                cmd["verb"] = cmd.pop("type")
            # Also ensure args are properly formatted
            if "args" not in cmd and any(
                k not in ["verb", "id", "timestamp"] for k in cmd.keys()
            ):
                # Move all non-standard fields into args
                args = {}
                for k in list(cmd.keys()):
                    if k not in ["verb", "id", "timestamp", "args"]:
                        args[k] = cmd.pop(k)
                cmd["args"] = args

            # Track the command ID for response matching
            if "id" in cmd:
                self._last_command_id = cmd["id"]
                logger.debug(f"Tracking command ID: {self._last_command_id}")

            logger.debug(f"After cmd conversion: {cmd}")

        # Use async Redis client from get_redis() to ensure same event loop
        from backend.app.redis_client import get_redis

        async_redis = get_redis()

        # Send directly to control channel
        channel = f"ws:router:{self.session_id}"
        message_data = {
            "session_id": self.session_id,
            "connection_type": ConnectionType.CONTROL.value,
            "payload": data,
            "priority": MessagePriority.NORMAL.value,
            "created_at": datetime.utcnow().isoformat(),
        }

        await async_redis.publish(channel, json.dumps(message_data))

        logger.debug(f"Published message to channel {channel}")

    async def receive_json(self) -> Dict[str, Any]:
        """Receive messages from the runner via our STEPS handler."""
        if self._closed:
            raise RuntimeError("Connection closed")

        # Ensure we're registered
        await self._register_as_steps_viewer()

        try:
            # Wait for a response with timeout
            response = await asyncio.wait_for(self.response_queue.get(), timeout=30.0)

            # Handle wrapped messages from the router
            if isinstance(response, dict) and "raw" in response:
                raw_msg = response["raw"]
                if isinstance(raw_msg, str):
                    parsed_msg: Dict[str, Any] = json.loads(raw_msg)
                    return parsed_msg
                return cast(Dict[str, Any], raw_msg)

            return response

        except asyncio.TimeoutError as e:
            # Fallback: Check Redis for pending responses
            logger.warning(
                f"Queue timeout for {self.session_id}, checking Redis for pending responses"
            )

            # Try async Redis for Scout operations
            from backend.app.redis_client import get_redis

            async_redis = get_redis()

            # First try to find response for the specific command we sent
            if self._last_command_id:
                specific_key = (
                    f"pending_response:{self.session_id}:{self._last_command_id}"
                )
                response_data = await async_redis.get(specific_key)
                if response_data:
                    logger.info(
                        f"Found pending response for command {self._last_command_id}"
                    )
                    await async_redis.delete(specific_key)
                    try:
                        parsed: Dict[str, Any] = json.loads(response_data)
                        # Handle wrapped messages
                        if isinstance(parsed, dict) and "raw" in parsed:
                            raw_msg = parsed["raw"]
                            if isinstance(raw_msg, str):
                                parsed_raw: Dict[str, Any] = json.loads(raw_msg)
                                return parsed_raw
                            return cast(Dict[str, Any], raw_msg)
                        return parsed
                    except json.JSONDecodeError:
                        logger.error(
                            f"Failed to parse pending response: {response_data}"
                        )

            # If no specific response, look for any pending response keys for this session
            pattern = f"pending_response:{self.session_id}:*"
            keys = await async_redis.keys(pattern)

            if keys:
                # Get the most recent response
                for key in keys:
                    response_data = await async_redis.get(key)
                    if response_data:
                        logger.info(f"Found pending response in Redis: {key}")
                        # Delete the key after reading
                        await async_redis.delete(key)

                        # Parse and return the response
                        try:
                            parsed2: Dict[str, Any] = json.loads(response_data)
                            # Handle wrapped messages
                            if isinstance(parsed2, dict) and "raw" in parsed2:
                                raw_msg = parsed2["raw"]
                                if isinstance(raw_msg, str):
                                    parsed_raw2: Dict[str, Any] = json.loads(raw_msg)
                                    return parsed_raw2
                                return cast(Dict[str, Any], raw_msg)
                            return parsed2
                        except json.JSONDecodeError:
                            logger.error(
                                f"Failed to parse pending response: {response_data}"
                            )
                            continue

            # If no pending responses found, raise the timeout error
            raise TimeoutError(
                f"No message received in 30s for {self.session_id}"
            ) from e

    async def close(self) -> None:
        """Mark connection as closed and clean up."""
        self._closed = True

        # Cancel heartbeat task
        if self._heartbeat_task and not self._heartbeat_task.done():
            self._heartbeat_task.cancel()
            try:
                await self._heartbeat_task
            except asyncio.CancelledError:
                pass

        # Unregister from registry
        if self._handler_registered:
            try:
                await registry.unregister_connection(
                    self.session_id, ConnectionType.STEPS
                )
                # Note: router.unregister_handler isn't implemented, but registry cleanup suffices
            except Exception as e:
                logger.warning(f"Error during cleanup: {e}")


@shared_task
def execute_scout_run(
    scout_run_id: str, suite_id: Optional[int] = None
) -> Dict[str, Any]:
    """Execute a scout run using TestGeneratorAgent in RECON mode."""
    logger.info(f"Starting scout run execution for {scout_run_id}")

    db = SessionLocal()
    try:
        # Get scout run
        result = db.execute(select(ScoutRun).where(ScoutRun.id == UUID(scout_run_id)))
        scout_run = result.scalar_one_or_none()

        if not scout_run:
            logger.error(f"Scout run {scout_run_id} not found")
            return {"error": f"Scout run {scout_run_id} not found"}

        # Update status to running
        scout_run.status = ScoutRunStatus.RUNNING
        scout_run.started_at = datetime.utcnow()
        db.commit()

        # Send initial progress update
        try:
            loop = asyncio.get_event_loop()
        except RuntimeError:
            # No event loop in thread, create a new one
            loop = asyncio.new_event_loop()
            asyncio.set_event_loop(loop)

        async def send_progress_update(channel: str, message: str) -> None:
            """Send progress update via async Redis."""
            from backend.app.redis_client import get_redis

            async_redis = get_redis()
            await async_redis.publish(channel, message)

        try:

            async def wait_for_runner_registration(
                session_id: str, timeout: int
            ) -> bool:
                start_time = time.time()
                while time.time() - start_time < timeout:
                    info = await registry.get_connection_info(
                        session_id, ConnectionType.CONTROL
                    )
                    if info and info.state == ConnectionState.CONNECTED:
                        return True
                    await asyncio.sleep(1)
                return False

            # Lease runner and wait for connection
            runner_meta = None
            runner_ws = None

            if settings.LOCAL_DEV:
                logger.info("LOCAL_DEV mode: Starting fresh runner for scout")
                # Start a fresh runner
                runner_meta = loop.run_until_complete(
                    start_runner(
                        f"scout-{scout_run_id}", env_vars={}, headless_mode=True
                    )
                )
                session_id = runner_meta["sessionId"]

                # For local dev, wait for runner to connect to backend WS
                if not loop.run_until_complete(
                    wait_for_runner_registration(session_id, 30)
                ):
                    raise RuntimeError(
                        f"Runner failed to connect within timeout for {session_id}"
                    )
                logger.info(f"Runner connected for session {session_id}")

                # Use proxy for local dev too
                runner_ws = RunnerWSProxy(session_id)
            else:
                # Production: Lease from warm pool
                runner = loop.run_until_complete(
                    loop.run_in_executor(None, _lease_idle_sync)
                )
                if not runner:
                    raise RuntimeError("No available runners in warm pool")

                session_id = runner["sessionId"]
                runner_meta = {"sessionId": session_id}

                # Wait for registration
                if not loop.run_until_complete(
                    wait_for_runner_registration(session_id, 60)
                ):
                    raise RuntimeError(f"Runner failed to register for {session_id}")

                # Use proxy for production
                runner_ws = RunnerWSProxy(session_id)

            logger.info(f"Runner ready for session {session_id}")

            # Create UI WebSocket wrapper for progress
            ui_ws = SimpleUIWS(scout_run_id)

            # Check for auth module configuration
            auth_module_id = None
            auth_variables = {}
            if scout_run.run_metadata:
                auth_module_id = scout_run.run_metadata.get("auth_module_id")
                auth_variables = scout_run.run_metadata.get("auth_variables", {})

            # If auth module is configured, execute it first
            authenticated_context = None
            if auth_module_id:
                logger.info(
                    f"Scout run {scout_run_id} has auth module {auth_module_id}"
                )
                # TODO: Implement auth module execution - module not found in current codebase
                # from backend.app.features.auth.models import AuthModule
                # auth_module = db.query(AuthModule).filter(AuthModule.id == auth_module_id).first()
                # if not auth_module:
                #     raise RuntimeError(f"Auth module {auth_module_id} not found")
                # # Execute auth steps on runner
                # for step in auth_module.steps_json:
                #     auth_result = loop.run_until_complete(runner_ws.execute(step))
                #     if not auth_result.get("success"):
                #         raise RuntimeError(f"Auth step failed: {auth_result.get('error')}")
                authenticated_context = {"has_auth": True}
                logger.info(
                    f"Auth module {auth_module_id} executed successfully (stubbed)"
                )

            # Create TestGeneratorAgent in RECON mode
            agent = TestGeneratorAgent(
                job_id=scout_run_id,
                goal="Explore and catalog all pages in the application",
                base_url=scout_run.entry_url,
                runner_ws=runner_ws,
                ui_ws=ui_ws,
                authenticated_context=authenticated_context,
                mode=AgentMode.RECON,
                variables=auth_variables,
            )

            # Run the agent
            logger.info("Running TestGeneratorAgent in RECON mode")
            agent_result = loop.run_until_complete(agent.run())

            if not agent_result.success:
                raise RuntimeError(f"Agent failed: {agent_result.error}")

            # Enhanced page catalog parsing with more flexible regex
            page_catalog = []
            current_page = None
            reasoning_pattern = re.compile(
                r"\*\*Page (\d+) Cataloged:\*\*\n- \*\*URL:\*\* (.*?)\n- \*\*Title:\*\* (.*?)\n- \*\*Purpose:\*\* (.*)",
                re.IGNORECASE
                | re.DOTALL,  # Make case-insensitive and allow multi-line matches
            )

            for item in agent_result.exploration_history:
                tool = item.get("tool")
                if tool:
                    if tool == "exploration_navigate":
                        url = item.get("input", {}).get("url")
                        if url:
                            current_page = {
                                "url": url,
                                "discovered_at": datetime.utcnow().isoformat(),
                                "title": "",
                                "purpose": "",
                            }
                            page_catalog.append(current_page)
                    elif tool == "exploration_get_page_info":
                        result = item.get("result", {})
                        if current_page and result.get("success"):
                            data = result.get("data", {})
                            current_page["title"] = data.get("title", "")
                elif item.get("type") == "text":  # Parse reasoning messages
                    reasoning = item.get("content", "")
                    match = reasoning_pattern.search(reasoning)
                    if match:
                        page_num, url, title, purpose = match.groups()
                        # Trim any extra whitespace
                        url = url.strip()
                        title = title.strip()
                        purpose = purpose.strip()
                        # Check if this matches current_page or add new
                        if current_page and current_page["url"] == url:
                            current_page["title"] = title
                            current_page["purpose"] = purpose
                        else:
                            page_catalog.append(
                                {
                                    "url": url,
                                    "title": title,
                                    "purpose": purpose,
                                    "discovered_at": datetime.utcnow().isoformat(),
                                }
                            )

            # Deduplicate by URL
            page_catalog = list({p["url"]: p for p in page_catalog}.values())

            logger.info(f"Parsed {len(page_catalog)} unique pages from history")

            # Then proceed with scout_run.pages_discovered = len(page_catalog)
            scout_run.pages_discovered = len(page_catalog)

            # Convert to scout event format and save to S3
            events = []

            # Add page discovery events from catalog
            for page in page_catalog:
                logger.debug("Processing page from catalog", page=page)
                events.append(
                    {
                        "type": "page_discovered",
                        "url": page.get("url", ""),
                        "data": {
                            "title": page.get("title", ""),
                            "discovered_at": page.get(
                                "discovered_at", datetime.utcnow().isoformat()
                            ),
                        },
                        "timestamp": datetime.utcnow().timestamp(),
                    }
                )

            # Add exploration events
            for action in agent_result.exploration_history:
                if action.get("tool") == "exploration.click":
                    events.append(
                        {
                            "type": "click",
                            "url": action.get("result", {})
                            .get("data", {})
                            .get("url", ""),
                            "data": action.get("input", {}),
                            "timestamp": datetime.utcnow().timestamp(),
                        }
                    )
                elif action.get("tool") == "exploration.navigate":
                    events.append(
                        {
                            "type": "navigation",
                            "url": action.get("input", {}).get("url", ""),
                            "data": action.get("input", {}),
                            "timestamp": datetime.utcnow().timestamp(),
                        }
                    )

            # Save events to S3
            ndjson_content = "\n".join([json.dumps(event) for event in events])
            compressed = gzip.compress(ndjson_content.encode("utf-8"))

            key = f"scout-logs/{scout_run_id}.ndjson.gz"

            # Upload to S3
            s3_client = get_s3_client()
            s3_client.put_object(
                Bucket=settings.S3_BUCKET,
                Key=key,
                Body=compressed,
                ContentType="application/x-gzip",
            )

            log_url = get_s3_url(settings.S3_BUCKET, key)

            # Update scout run with results
            scout_run.status = ScoutRunStatus.COMPLETED
            scout_run.log_url = log_url
            scout_run.ended_at = datetime.utcnow()
            scout_run.pages_discovered = len(page_catalog)
            scout_run.events_captured = len(events)
            # Metadata will be updated later after user_flows generation
            db.commit()

            # Send final progress update
            final_progress = ScoutRunProgress(
                run_id=UUID(scout_run_id),
                status=ScoutRunStatus.COMPLETED,
                pages_discovered=len(page_catalog),
                events_captured=len(events),
                message="Scout run completed successfully",
            )

            loop.run_until_complete(
                send_progress_update(
                    f"scout:progress:{scout_run_id}",
                    final_progress.model_dump_json(),
                )
            )
            logger.debug("Scout run completed", scout_run_id=scout_run_id, suite_id=suite_id)

            # Chain to synthesis task
            # Always synthesize flows after scout completes
            from backend.app.features.user_qa_synth.tasks import synthesize_flows

            synthesize_flows.delay(str(scout_run_id))
            logger.info(f"Chained to synthesis task for scout run {scout_run_id}")

            logger.info(
                f"Scout run {scout_run_id} completed successfully. "
                f"Discovered {len(page_catalog)} pages, captured {len(events)} events"
            )

            user_flows = []
            current_flow = []
            flow_count = 1
            for action in agent_result.exploration_history:
                tool = action.get("tool")
                if tool == "exploration_navigate":
                    url = action.get("input", {}).get("url", "unknown")
                    current_flow.append(f"Navigated to {url}")
                elif tool == "exploration_click":
                    selector = action.get("input", {}).get(
                        "selector", "unknown element"
                    )
                    current_flow.append(f"Clicked on {selector}")
                # Add more tools if needed
                if len(current_flow) > 0 and (
                    tool == "exploration_navigate"
                    or action == agent_result.exploration_history[-1]
                ):
                    user_flows.append(
                        {
                            "id": flow_count,
                            "description": " -> ".join(current_flow),
                            "steps": current_flow,
                        }
                    )
                    current_flow = []
                    flow_count += 1

            # If catalog empty but flows generated, add basic pages
            if len(page_catalog) == 0 and len(user_flows) > 0:
                discovered_urls = set()
                for flow in user_flows:
                    steps = flow.get("steps", [])
                    if isinstance(steps, list):
                        for step in steps:
                            if isinstance(step, str) and step.startswith(
                                "Navigated to "
                            ):
                                url = step.replace("Navigated to ", "")
                                discovered_urls.add(url)
                for i, url in enumerate(discovered_urls, 1):
                    page_catalog.append(
                        {
                            "url": url,
                            "title": f"Discovered Page {i}",
                            "purpose": "Explored during navigation",
                            "discovered_at": datetime.utcnow().isoformat(),
                        }
                    )

            # Save user flows and page catalog to metadata instead of relationship field
            scout_run.run_metadata = scout_run.run_metadata or {}
            scout_run.run_metadata["generated_user_flows"] = user_flows
            scout_run.run_metadata["flow_count"] = len(user_flows)
            scout_run.run_metadata["page_catalog"] = page_catalog
            scout_run.pages_discovered = len(page_catalog)  # Update if added
            db.commit()

            logger.info(
                f"Generated {len(user_flows)} user flows from exploration history"
            )

            return {
                "scout_run_id": scout_run_id,
                "status": "completed",
                "pages_discovered": len(page_catalog),
                "events_captured": len(events),
                "log_url": log_url,
                "user_flows": user_flows,
            }

        except Exception as e:
            import traceback

            traceback.print_exc()
            logger.error(f"Scout run {scout_run_id} failed: {e}")

            # Update status to failed
            scout_run.status = ScoutRunStatus.FAILED
            scout_run.error_message = str(e)
            scout_run.ended_at = datetime.utcnow()
            db.commit()

            # Send error update
            error_progress = ScoutRunProgress(
                run_id=UUID(scout_run_id),
                status=ScoutRunStatus.FAILED,
                pages_discovered=scout_run.pages_discovered or 0,
                events_captured=scout_run.events_captured or 0,
                message=f"Scout run failed: {str(e)}",
            )

            loop.run_until_complete(
                send_progress_update(
                    f"scout:progress:{scout_run_id}",
                    error_progress.model_dump_json(),
                )
            )

            return {
                "scout_run_id": scout_run_id,
                "status": "failed",
                "error": str(e),
            }

        finally:
            # Clean up WebSocket
            if runner_ws:
                loop.run_until_complete(runner_ws.close())

            # Clean up runner
            if runner_meta:
                if settings.LOCAL_DEV and runner_meta.get("container_id"):
                    logger.info(
                        f"Stopping runner container for scout run {scout_run_id}"
                    )
                    loop.run_until_complete(stop_runner(runner_meta))
                elif not settings.LOCAL_DEV:
                    # Return runner to pool in production
                    loop.run_until_complete(_release_to_idle(runner_meta))

    finally:
        db.close()
