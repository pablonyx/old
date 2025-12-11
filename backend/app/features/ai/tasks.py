"""Celery tasks for AI test generation."""

import asyncio
import json
import traceback
import uuid
from datetime import datetime
from typing import Any, Dict, Optional, cast

import aiohttp
import structlog
from celery import shared_task
from sqlalchemy.orm import Session

from backend.app.container_manager import start_runner, stop_runner
from backend.app.core import settings
from backend.app.core.db import get_db
from backend.app.core.schemas import StepStatus
from backend.app.features.ai.models import DraftTest, DraftTestStatus
from backend.app.features.ai.service import TestGenerationService
from backend.app.features.runs.models import Run, RunStatus, StepResult
from backend.app.features.tests.models import TestVersion
from backend.app.features.worker.ws_registry import (
    ConnectionState,
    ConnectionType,
    registry,
)
from backend.app.features.worker.ws_router import MessagePriority, router

logger = structlog.get_logger(__name__)


class RunnerWSProxy:
    """Proxy for sending/receiving messages to runner via registry/router."""

    def __init__(self, session_id: str):
        self.session_id = session_id
        self.response_queue: asyncio.Queue[Dict[str, Any]] = asyncio.Queue()
        self._closed = False
        self._handler_registered = False
        self._heartbeat_task: Optional[asyncio.Task[None]] = None
        self._last_command_id = None  # Track last command ID for response matching

    async def _register_as_steps_viewer(self) -> None:
        """Register as a pseudo-STEPS viewer to receive runner responses."""
        if self._handler_registered or self._closed:
            return

        # Register as a STEPS connection so we receive forwarded messages
        await registry.register_connection(
            self.session_id,
            ConnectionType.STEPS,
            {
                "type": "ai_test_gen_proxy",
                "connected_at": datetime.utcnow().isoformat(),
            },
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
                break
            except Exception as e:
                logger.warning(f"Heartbeat error: {e}")
                if self._closed:
                    break  # type: ignore[unreachable]

    async def send_json(self, data: Dict[str, Any]) -> None:
        """Send message to runner via synchronous Redis to avoid event loop issues."""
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

        # Use synchronous Redis to avoid event loop conflicts
        from backend.app.db.redis import sync_redis_client as sync_redis

        # Send directly to control channel
        channel = f"ws:router:{self.session_id}"
        message_data = {
            "session_id": self.session_id,
            "connection_type": ConnectionType.CONTROL.value,
            "payload": data,
            "priority": MessagePriority.NORMAL.value,
            "created_at": datetime.utcnow().isoformat(),
        }

        sync_redis.publish(channel, json.dumps(message_data))
        sync_redis.close()

        logger.debug(f"Published message to channel {channel}")

    async def receive_json(self) -> Dict[str, Any]:
        """Receive messages from the runner via our STEPS handler."""
        if self._closed:
            raise RuntimeError("Connection closed")

        # Ensure we're registered
        await self._register_as_steps_viewer()

        # Wait for response with timeout
        try:
            # If we're tracking a command ID, filter responses
            while True:
                response = await asyncio.wait_for(
                    self.response_queue.get(), timeout=30.0
                )

                # If we have a tracked command ID, check if this response matches
                if self._last_command_id:
                    response_id = response.get("id") or response.get("actionId")  # type: ignore[unreachable]
                    if response_id == self._last_command_id:
                        # This is the response we're waiting for
                        self._last_command_id = None  # Clear tracking
                        return response
                    else:
                        # This response is for a different command, keep waiting
                        logger.debug(
                            f"Ignoring response for different command: {response_id}"
                        )
                        continue
                else:
                    # No specific command tracked, return any response
                    return response
        except asyncio.TimeoutError as e:
            raise RuntimeError("Timeout waiting for runner response") from e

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


@shared_task(bind=True, name="ai.generate_test")
def run_test_generation(
    self: Any,
    job_id: str,
    goal: str,
    organization_id: int,
    base_url: Optional[str] = None,
    user_id: Optional[int] = None,
    suite_id: Optional[int] = None,
    business_logic: Optional[str] = None,
    auth_module_id: Optional[int] = None,
) -> Dict[str, Any]:
    """
    Celery task to run AI test generation.

    This task:
    1. Creates a DraftTest record
    2. Leases a warm pool runner
    3. Establishes WebSocket connections
    4. Runs the test generator agent
    5. Saves results to database
    """
    try:
        # Run async code in the current event loop
        loop = asyncio.get_event_loop()
        result = loop.run_until_complete(
            _run_test_generation_async(
                job_id=job_id,
                goal=goal,
                base_url=base_url or settings.DEFAULT_BASE_URL,
                organization_id=organization_id,
                user_id=user_id or 1,  # Default to system user if not provided
                suite_id=suite_id,
                business_logic=business_logic,
                auth_module_id=auth_module_id,
            )
        )

        # Get the draft test created by the service
        db: Session = next(get_db())
        try:
            service = TestGenerationService(db)
            draft_test = service.get_draft_test(job_id)

            return {
                "success": result["success"],
                "draft_test_id": draft_test.id if draft_test else None,
                "job_id": job_id,
                "error": result.get("error"),
            }
        finally:
            db.close()

    except Exception as e:
        import traceback

        traceback.print_exc()
        logger.error("Test generation failed", error=str(e), job_id=job_id)
        return {
            "success": False,
            "error": str(e),
            "job_id": job_id,
        }


async def _run_test_generation_async(
    job_id: str,
    goal: str,
    base_url: str,
    organization_id: int,
    user_id: int,
    suite_id: Optional[int] = None,
    business_logic: Optional[str] = None,
    auth_module_id: Optional[int] = None,
) -> Dict[str, Any]:
    """Async implementation of test generation."""
    runner_session_id: Optional[str] = None
    runner_meta: Optional[Dict[str, Any]] = None
    runner_ws: Optional[RunnerWSProxy] = None
    ui_ws_handler: Optional[UIWebSocketHandler] = None

    try:
        # Use Redis client from connection pool
        from backend.app.redis_client import get_redis

        redis_client = await get_redis()
        logger.info(
            "Using Redis client from connection pool for test generation", job_id=job_id
        )

        # Start a new container for this test generation job
        logger.info("Starting new runner container", job_id=job_id)

        runner_meta = await start_runner(
            session_id=f"tg-{job_id}",
            headless_mode=False,
            env_vars={"BASE_URL": base_url},
        )

        if not runner_meta:
            raise RuntimeError("Failed to start runner")
        runner_session_id = runner_meta.get("sessionId")
        if not runner_session_id:
            raise RuntimeError("No session ID returned from runner")
        logger.info(
            "Started runner container", session_id=runner_session_id, job_id=job_id
        )

        # Wait for runner to register with the backend
        async def wait_for_runner_registration(session_id: str, timeout: int) -> bool:
            start_time = asyncio.get_event_loop().time()
            while asyncio.get_event_loop().time() - start_time < timeout:
                info = await registry.get_connection_info(
                    session_id, ConnectionType.CONTROL
                )
                if info and info.state == ConnectionState.CONNECTED:
                    return True
                await asyncio.sleep(1)
            return False

        if not await wait_for_runner_registration(runner_session_id, 30):
            raise RuntimeError(
                f"Runner failed to connect within timeout for {runner_session_id}"
            )
        logger.info(f"Runner connected for session {runner_session_id}")

        # Use the proxy instead of direct WebSocket connection
        runner_ws = RunnerWSProxy(runner_session_id)
        logger.info("Created RunnerWSProxy for communication")

        # Wait briefly for the runner to be ready
        logger.info("Waiting for runner to be ready")
        await asyncio.sleep(1.0)

        # Setup runner session - wait for response after each command
        logger.info("Sending SESSION_ID command")
        await runner_ws.send_json(
            {
                "type": "SESSION_ID",
                "id": str(uuid.uuid4()),
                "sessionId": job_id,  # Use job_id for artifact storage
            }
        )

        # Wait briefly for command to be processed
        await asyncio.sleep(0.1)

        # Send base URL
        logger.info("Sending ENV_SETUP command")
        await runner_ws.send_json(
            {
                "type": "ENV_SETUP",
                "id": str(uuid.uuid4()),
                "env": {},
                "baseUrl": base_url,
            }
        )

        # Wait briefly for command to be processed
        await asyncio.sleep(0.1)

        # Start rrweb recording for this test generation session
        recording_job_id = f"ai-gen-{job_id}"
        start_time = asyncio.get_event_loop().time()

        logger.info(
            "Starting rrweb recording",
            job_id=recording_job_id,
            runner_session_id=runner_session_id,
        )

        # Send the start recording command
        recording_cmd = {
            "type": "startRrwebRecording",
            "id": str(uuid.uuid4()),
            "data": {"jobId": recording_job_id},
        }
        logger.info("Sending rrweb start command", command=recording_cmd)
        await runner_ws.send_json(recording_cmd)

        # Wait for recording to start and check for acknowledgment
        recording_started = False
        start_wait = asyncio.get_event_loop().time()
        while (
            not recording_started
            and (asyncio.get_event_loop().time() - start_wait) < 2.0
        ):
            try:
                msg = await asyncio.wait_for(runner_ws.receive_json(), timeout=0.1)
                if "event" in msg or "type" in msg:
                    logger.info(
                        "Response after rrweb command",
                        event_type=msg.get("event") or msg.get("type"),
                        data=msg,
                    )
                    # Check for any acknowledgment or error
                    if msg.get("event") in [
                        "command_status",
                        "rrwebRecordingStarted",
                    ]:
                        recording_started = True
                        logger.info(
                            "Recording acknowledged",
                            event_type=msg.get("event"),
                        )
            except asyncio.TimeoutError:
                continue

        if recording_started:
            logger.info("rrweb recording started successfully", job_id=recording_job_id)
        else:
            logger.warning(
                "No explicit recording acknowledgment received, continuing",
                job_id=recording_job_id,
            )

        # Create UI WebSocket handler with the new Redis client
        ui_ws_handler = UIWebSocketHandler(job_id, redis_client)

        # NOTE: We don't start the response listener to avoid event loop issues
        # The clarification handling can be done through the main WebSocket

        # Start status updater in background
        status_updater = asyncio.create_task(
            _update_draft_status(job_id, ui_ws_handler)
        )

        # NOTE: We don't start a background runner message handler here
        # because the TestGeneratorAgent needs exclusive access to the
        # runner WebSocket to avoid concurrent receive() calls

        try:
            # Use the test generation service
            logger.info("Getting database session", job_id=job_id)
            db: Session = next(get_db())
            try:
                logger.info("Creating TestGenerationService", job_id=job_id)
                service = TestGenerationService(db)
                logger.info("Calling service.generate_test", job_id=job_id, goal=goal)
                result = await service.generate_test(
                    job_id=job_id,
                    goal=goal,
                    base_url=base_url,
                    runner_ws=runner_ws,
                    ui_ws=ui_ws_handler,
                    organization_id=organization_id,
                    created_by_id=user_id,
                    suite_id=suite_id,
                    business_logic=business_logic,
                    auth_module_id=auth_module_id,
                )
                logger.info(
                    "Service.generate_test completed",
                    job_id=job_id,
                    success=result.get("success"),
                )

                # Stop rrweb recording and get URL
                duration_ms = int((asyncio.get_event_loop().time() - start_time) * 1000)
                rrweb_url = None
                rrweb_event_count = None

                try:
                    logger.info(
                        "Stopping rrweb recording",
                        job_id=recording_job_id,
                        duration_ms=duration_ms,
                    )
                    await runner_ws.send_json(
                        {
                            "type": "stopRrwebRecording",
                            "id": str(uuid.uuid4()),
                            "data": {"jobId": recording_job_id},
                        }
                    )
                    logger.info(
                        "Sent stop recording command, waiting for response",
                        job_id=recording_job_id,
                    )

                    # Wait for recording URL with timeout
                    start_wait = asyncio.get_event_loop().time()
                    messages_received = 0
                    while (
                        asyncio.get_event_loop().time() - start_wait < 10.0
                    ):  # 10 second timeout
                        try:
                            msg = await asyncio.wait_for(
                                runner_ws.receive_json(), timeout=0.5
                            )
                            messages_received += 1
                            if "event" in msg or "type" in msg:
                                logger.info(
                                    "Received WebSocket message while waiting for recording",
                                    event_type=msg.get("event") or msg.get("type"),
                                    job_id=msg.get("jobId"),
                                    message_num=messages_received,
                                )

                                if msg.get("event") == "rrwebRecordingSaved":
                                    logger.info(
                                        "Got rrwebRecordingSaved event", data=msg
                                    )
                                    # Ensure data["data"] is a dict before accessing
                                    if msg.get("data") and isinstance(
                                        msg.get("data"), dict
                                    ):
                                        if msg["data"].get("jobId") == recording_job_id:
                                            rrweb_url = msg["data"].get("url")
                                            rrweb_event_count = msg["data"].get(
                                                "eventCount"
                                            )
                                            logger.info(
                                                "Recording saved successfully",
                                                url=rrweb_url,
                                                event_count=rrweb_event_count,
                                                job_id=recording_job_id,
                                            )
                                            break
                                        else:
                                            logger.warning(
                                                "Got recording for different job",
                                                expected=recording_job_id,
                                                got=msg["data"].get("jobId"),
                                            )
                                    else:
                                        logger.warning(
                                            "rrwebRecordingSaved event has invalid data structure",
                                            data_type=type(msg.get("data")).__name__,
                                        )
                        except asyncio.TimeoutError:
                            logger.debug(
                                "Timeout waiting for recording, continuing",
                                elapsed=asyncio.get_event_loop().time() - start_wait,
                                messages_so_far=messages_received,
                            )
                            continue

                    if not rrweb_url:
                        logger.warning(
                            "Timed out waiting for recording URL",
                            job_id=recording_job_id,
                            messages_received=messages_received,
                            wait_duration=asyncio.get_event_loop().time() - start_wait,
                        )
                except Exception as e:
                    logger.error(
                        "Failed to stop rrweb recording",
                        error=str(e),
                        job_id=recording_job_id,
                        traceback=traceback.format_exc(),
                    )

                # Update draft test with recording info
                logger.info(
                    "Attempting to update draft test",
                    job_id=job_id,
                    has_url=bool(rrweb_url),
                    url=rrweb_url,
                    event_count=rrweb_event_count,
                    duration_ms=duration_ms,
                )

                if rrweb_url:
                    try:
                        draft = db.query(DraftTest).filter_by(job_id=job_id).first()
                        if draft:
                            logger.info(
                                "Found draft test to update",
                                draft_id=draft.id,
                                current_status=draft.status,
                                current_rrweb_url=draft.rrweb_url,
                            )

                            draft.rrweb_url = rrweb_url
                            draft.rrweb_event_count = rrweb_event_count
                            draft.duration_ms = duration_ms
                            db.commit()

                            # Verify update
                            db.refresh(draft)
                            logger.info(
                                "Updated and verified draft test with recording",
                                job_id=job_id,
                                draft_id=draft.id,
                                saved_url=draft.rrweb_url,
                                saved_event_count=draft.rrweb_event_count,
                                saved_duration=draft.duration_ms,
                            )
                        else:
                            logger.error(
                                "Draft test not found for recording update",
                                job_id=job_id,
                            )
                    except Exception as e:
                        logger.error(
                            "Failed to update draft test with recording",
                            error=str(e),
                            job_id=job_id,
                            traceback=traceback.format_exc(),
                        )
                        db.rollback()
                else:
                    logger.warning(
                        "No rrweb URL received, skipping draft update",
                        job_id=job_id,
                    )

                return cast(Dict[str, Any], result)
            finally:
                db.close()
        finally:
            status_updater.cancel()
            try:
                await status_updater
            except asyncio.CancelledError:
                pass

    except Exception as e:
        logger.error(
            "Test generation async failed",
            error=str(e),
            traceback=traceback.format_exc(),
        )
        return {
            "success": False,
            "error": str(e),
        }
    finally:
        # Clean up
        if runner_ws:
            await runner_ws.close()
        if runner_meta:
            await stop_runner(runner_meta)
            logger.info("Stopped runner container", session_id=runner_session_id)

        # Clean up UI handler listener task
        if (
            "ui_ws_handler" in locals()
            and ui_ws_handler is not None
            and hasattr(ui_ws_handler, "_listener_task")
        ):
            if ui_ws_handler._listener_task and not ui_ws_handler._listener_task.done():
                ui_ws_handler._listener_task.cancel()
                try:
                    await ui_ws_handler._listener_task
                except asyncio.CancelledError:
                    pass

        # Clean up Redis client
        if "redis_client" in locals():
            try:
                await redis_client.close()
                logger.info("Closed Redis client", job_id=job_id)
            except Exception as e:
                logger.error("Error closing Redis client", error=str(e), job_id=job_id)


async def _handle_runner_messages(
    runner_ws: Any, ui_handler: "UIWebSocketHandler"
) -> None:
    """Handle incoming messages from runner and forward to UI."""
    try:
        async for msg in runner_ws:
            if msg.type == aiohttp.WSMsgType.TEXT:
                try:
                    data = json.loads(msg.data)
                    if not isinstance(data, dict):
                        continue
                except Exception:
                    # Not JSON or not a dict – ignore
                    continue

                # Forward command_status events to UI
                if data.get("event") == "command_status":
                    await ui_handler.send_json(
                        {
                            "event": "runner_status",
                            "data": data,
                            "timestamp": datetime.utcnow().isoformat(),
                        }
                    )
            elif msg.type == aiohttp.WSMsgType.ERROR:
                logger.error("Runner WebSocket error", error=runner_ws.exception())
                break
    except Exception as e:
        logger.error("Error handling runner messages", error=str(e))


async def _update_draft_status(job_id: str, ui_handler: "UIWebSocketHandler") -> None:
    """Monitor Redis events and update draft test status in database."""

    from backend.app.core.db import get_db
    from backend.app.features.ai.models import DraftTest, DraftTestStatus

    logger.info("Starting draft status updater", job_id=job_id)

    # Use Redis client from connection pool
    try:
        from backend.app.redis_client import get_redis

        redis_client = await get_redis()
        channel_name = f"ai:test-gen:{job_id}"
        pubsub = redis_client.pubsub()
        await pubsub.subscribe(channel_name)
        logger.info("Successfully subscribed to Redis channel", channel=channel_name)
    except Exception as e:
        logger.error(
            "Failed to create Redis client or subscribe", error=str(e), job_id=job_id
        )
        return

    try:
        async for message in pubsub.listen():
            if message["type"] == "message":
                try:
                    data_str = message["data"]
                    if isinstance(data_str, bytes):
                        data_str = data_str.decode("utf-8")

                    data = json.loads(data_str)
                    event = data.get("event")

                    # Update status based on event
                    if event == "clarification_needed":
                        # Update draft test status and question
                        db: Session = next(get_db())
                        try:
                            draft = db.query(DraftTest).filter_by(job_id=job_id).first()
                            if draft:
                                draft.status = (
                                    DraftTestStatus.WAITING_CLARIFICATION.value
                                )
                                # Safely extract question from data
                                question = None
                                if data.get("data") and isinstance(
                                    data.get("data"), dict
                                ):
                                    question = data["data"].get("question")
                                draft.clarification_question = question
                                db.commit()
                                logger.info(
                                    "Updated draft status to waiting_clarification",
                                    job_id=job_id,
                                )
                        finally:
                            db.close()

                    elif event == "clarification_answer":
                        # Clear clarification question and set back to generating
                        db2: Session = next(get_db())
                        try:
                            draft = (
                                db2.query(DraftTest).filter_by(job_id=job_id).first()
                            )
                            if draft:
                                draft.status = DraftTestStatus.GENERATING.value
                                draft.clarification_question = None
                                db2.commit()
                                logger.info(
                                    "Updated draft status back to generating",
                                    job_id=job_id,
                                )
                        finally:
                            db2.close()

                except Exception as e:
                    logger.error(
                        "Error updating draft status", error=str(e), job_id=job_id
                    )

    except Exception as e:
        logger.error("Status updater error", error=str(e), job_id=job_id)
    finally:
        try:
            await pubsub.unsubscribe(channel_name)
            await pubsub.close()
            await redis_client.close()
            logger.info("Redis client closed successfully", job_id=job_id)
        except Exception as e:
            logger.error("Error closing Redis connections", error=str(e), job_id=job_id)


class UIWebSocketHandler:
    """Handler for UI WebSocket communication via Redis pub/sub."""

    def __init__(self, job_id: str, redis_client: Any):
        self.job_id = job_id
        self.redis: Any = redis_client
        self.channel_name = f"ai:test-gen:{job_id}"
        self._clarification_future: Optional[asyncio.Future[Any]] = None
        self._listener_task: Optional[asyncio.Task[Any]] = None

    async def send_json(self, data: Dict[str, Any]) -> None:
        """Send JSON data to UI via Redis."""
        logger.info(
            "UIWebSocketHandler publishing to Redis",
            channel=self.channel_name,
            event_type=data.get("event"),
            has_data=bool(data.get("data")),
            job_id=self.job_id,
        )
        await self.redis.publish(self.channel_name, json.dumps(data))

    async def receive_json(self) -> Dict[str, Any]:
        """Wait for a response from UI (for clarifications)."""
        # Start listener if not already running
        if not self._listener_task or self._listener_task.done():
            self._listener_task = asyncio.create_task(
                self._start_clarification_listener()
            )

        # Create a future to wait for clarification response
        self._clarification_future = asyncio.Future()

        # Wait for response with timeout
        try:
            result = await asyncio.wait_for(self._clarification_future, timeout=300.0)
            return cast(Dict[str, Any], result)
        finally:
            self._clarification_future = None

    async def _start_clarification_listener(self) -> None:
        """Listen for clarification responses on the clarification channel."""
        clarification_channel = f"ai:clarification:{self.job_id}"
        pubsub = self.redis.pubsub()
        await pubsub.subscribe(clarification_channel)

        logger.info(f"Started listening for clarifications on {clarification_channel}")

        try:
            async for message in pubsub.listen():
                if message["type"] == "message":
                    try:
                        data = json.loads(message["data"])
                        logger.info(f"Received clarification response: {data}")

                        # If we're waiting for a clarification and this is an answer
                        if (
                            self._clarification_future
                            and not self._clarification_future.done()
                        ):
                            if data.get("event") == "clarification_answer":
                                self._clarification_future.set_result(data)
                    except Exception as e:
                        logger.error(
                            "Error handling clarification response", error=str(e)
                        )
        except asyncio.CancelledError:
            logger.info("Clarification listener cancelled")
        finally:
            await pubsub.unsubscribe(clarification_channel)
            await pubsub.close()


@shared_task(bind=True, name="ai.regenerate_failed_test", max_retries=3)
def regenerate_failed_test(
    self: Any,
    failed_run_id: str,
    organization_id: int,
    user_id: int,
) -> Dict[str, Any]:
    """
    Regenerate a failed test using AI.

    This task:
    1. Loads the failed run and test details
    2. Creates an enhanced goal from failure context
    3. Generates a new test using AI
    4. Auto-promotes if successful
    5. Queues the regenerated test for execution
    """
    logger.info(
        "Starting AI failover regeneration",
        failed_run_id=failed_run_id,
        organization_id=organization_id,
        user_id=user_id,
    )

    db: Session = next(get_db())
    try:
        # 1. Load failed run and test details
        failed_run = db.query(Run).filter_by(id=failed_run_id).first()
        if not failed_run:
            logger.error("Failed run not found", run_id=failed_run_id)
            return {"success": False, "error": "Failed run not found"}

        test_version = failed_run.test_version
        if not test_version:
            logger.error("Test version not found for run", run_id=failed_run_id)
            return {"success": False, "error": "Test version not found"}

        test_case = test_version.test_case
        if not test_case:
            logger.error(
                "Test case not found for test version", test_version_id=test_version.id
            )
            return {"success": False, "error": "Test case not found"}

        # Check regeneration count to prevent infinite loops
        regeneration_count = (
            db.query(Run)
            .filter(
                Run.parent_run_id == failed_run_id,
                Run.is_regeneration is True,
            )
            .count()
        )

        if regeneration_count >= settings.AI_FAILOVER_MAX_ATTEMPTS:
            logger.warning(
                "Max regeneration attempts reached",
                run_id=failed_run_id,
                attempts=regeneration_count,
                max_attempts=settings.AI_FAILOVER_MAX_ATTEMPTS,
            )
            return {
                "success": False,
                "error": f"Max regeneration attempts ({settings.AI_FAILOVER_MAX_ATTEMPTS}) reached",
            }

        # 2. Create enhanced goal from failure context
        failed_step = (
            db.query(StepResult)
            .filter_by(run_id=failed_run_id)
            .filter(StepResult.status == StepStatus.failed)
            .order_by(StepResult.order)
            .first()
        )

        error_context = ""
        if failed_step:
            step_description = failed_step.description or "Unknown step"
            error_message = failed_step.error_message or "Unknown error"
            error_context = f"""
The previous test failed at step: "{step_description}"
Error: {error_message}

Please create a new test that achieves the same goal but uses different selectors or approaches to avoid this error.
"""

        enhanced_goal = f"""
Original Goal: {test_case.business_logic_description or test_case.name}

{error_context}

Important: This is an AI failover regeneration. The test should:
1. Achieve the same business goal as the original test
2. Use alternative approaches or selectors where the previous test failed
3. Be more robust to UI changes
"""

        # 3. Create new draft test with failover context
        job_id = str(uuid.uuid4())
        draft_test = DraftTest(
            job_id=job_id,
            organization_id=organization_id,
            created_by_id=user_id,
            goal=enhanced_goal,
            base_url=test_case.base_url.url
            if test_case.base_url
            else settings.DEFAULT_BASE_URL,
            status=DraftTestStatus.PENDING,
            suite_id=test_case.suite_id,
            is_failover=True,
            parent_test_id=test_case.id,
            parent_run_id=failed_run_id,
            config_auth_module_id=test_case.auth_module_id,
        )
        db.add(draft_test)
        db.commit()

        logger.info(
            "Created draft test for failover",
            draft_test_id=draft_test.id,
            job_id=job_id,
            parent_test_id=test_case.id,
        )

        # 4. Run test generation
        generation_result = run_test_generation.apply_async(
            args=[
                job_id,
                enhanced_goal,
                organization_id,
            ],
            kwargs={
                "base_url": draft_test.base_url,
                "user_id": user_id,
                "suite_id": test_case.suite_id,
                "business_logic": test_case.business_logic_description,
                "auth_module_id": test_case.auth_module_id,
            },
        ).get(
            timeout=300
        )  # 5 minute timeout

        if not generation_result.get("success"):
            logger.error(
                "Test generation failed",
                job_id=job_id,
                error=generation_result.get("error"),
            )
            return cast(Dict[str, Any], generation_result)

        # 5. Auto-promote if successful
        db.refresh(draft_test)
        if draft_test.status == DraftTestStatus.COMPLETED:
            logger.info("Draft test completed, promoting to new version", job_id=job_id)

            # Create new test version
            new_version = TestVersion(
                test_case_id=test_case.id,
                version_number=test_version.version_number + 1,
                steps=draft_test.test_json.get("steps", [])
                if draft_test.test_json
                else [],
                created_by_id=user_id,
                promoted_from_draft_id=draft_test.id,
                promoted_at=datetime.utcnow(),
            )
            db.add(new_version)

            # Update test case to use new version
            test_case.current_version_id = new_version.id

            # Mark draft as promoted
            draft_test.status = DraftTestStatus.PROMOTED

            db.commit()
            db.refresh(new_version)

            logger.info(
                "Created new test version from failover",
                test_case_id=test_case.id,
                new_version_id=new_version.id,
                version_number=new_version.version_number,
            )

            # 6. Create and queue new run with regeneration flag
            new_run = Run(
                id=str(uuid.uuid4()),
                test_version_id=new_version.id,
                organization_id=organization_id,
                user_id=user_id,
                trigger=failed_run.trigger,
                environment_id=failed_run.environment_id,
                status=RunStatus.queued,
                is_regeneration=True,
                parent_run_id=failed_run_id,
                scenario_index=failed_run.scenario_index,
                scenario_name=failed_run.scenario_name,
                scenario_data=failed_run.scenario_data,
            )
            db.add(new_run)
            db.commit()

            logger.info(
                "Created regenerated run",
                new_run_id=new_run.id,
                parent_run_id=failed_run_id,
            )

            # Queue the regenerated test
            from backend.app.tasks.run_executor import run_single_test

            run_single_test.delay(new_run.id)

            return {
                "success": True,
                "draft_test_id": draft_test.id,
                "new_version_id": new_version.id,
                "new_run_id": new_run.id,
                "regeneration_count": regeneration_count + 1,
            }
        else:
            logger.error(
                "Draft test not completed successfully",
                job_id=job_id,
                status=draft_test.status,
                error=draft_test.error_message,
            )
            return {
                "success": False,
                "error": f"Test generation failed with status: {draft_test.status}",
                "draft_test_id": draft_test.id,
            }

    except Exception as e:
        logger.error(
            "Failed to regenerate test",
            error=str(e),
            failed_run_id=failed_run_id,
            traceback=traceback.format_exc(),
        )
        db.rollback()
        return {
            "success": False,
            "error": str(e),
        }
    finally:
        db.close()
