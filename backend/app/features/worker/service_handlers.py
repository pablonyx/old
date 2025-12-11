"""Updated WebSocket handlers using registry and router for horizontal scaling."""

import asyncio
import json
import time
from datetime import datetime
from typing import Any, Dict, Optional, cast

from fastapi import WebSocket, WebSocketDisconnect
from fastapi.websockets import WebSocketState
from redis.asyncio import Redis

from backend.app.core import settings
from backend.app.core.category_logger import LogCategory, get_logger
from backend.app.core.steps import StepValidationError, validate_step
from backend.app.features.studio.recording_processor import RecordedEvent
from backend.app.features.suites.redis_variables import set_suite_variable
from backend.app.features.worker.proxy import proxy_manager
from backend.app.features.worker.service import (
    RUNNER_HEARTBEAT_KEY,
    RUNNER_HEARTBEAT_TTL,
    _provision_files_to_runner,
    get_recording_processor,
)
from backend.app.features.worker.types import ConnectionType
from backend.app.features.worker.ws_registry import registry
from backend.app.features.worker.ws_router import MessagePriority, router
from backend.app.redis_client import get_redis

# Initialize logger
logger = get_logger(__name__)

# Get Redis client for this event loop
# Redis client will be initialized on first use
_redis_client: Optional[Redis] = None

# Track last log times for rate limiting debug logs
_last_log_times: Dict[str, float] = {}


async def _get_redis() -> Redis:
    """Get or create Redis client."""
    global _redis_client
    if _redis_client is None:
        _redis_client = await get_redis()
    return _redis_client


async def handle_control_websocket(websocket: WebSocket, session_id: str) -> None:
    """
    Handle WebSocket connections for the control channel with horizontal scaling support.

    Args:
        websocket: The WebSocket connection
        session_id: The session ID
    """
    connect_time_ms = int(time.time() * 1000)
    logger.info(
        f"DEBUG_RUNNER: [CONTROL_HANDLER_START] session_id={session_id} process_id={registry.process_id} websocket_state={websocket.client_state}"
    )
    logger.info(
        f"[POOL_DIAGNOSTIC] CONNECTION_START: session_id={session_id} websocket_state={websocket.client_state}"
    )
    logger.info(
        f"[PERF_TIMING] session_id={session_id} step=control_ws_connected time={connect_time_ms} elapsed=0"
    )

    # Track WebSocket state
    ws_active = True

    # Register connection in registry
    is_warm = session_id.startswith("warm-")

    # Determine connection purpose
    purpose = "warm_pool" if is_warm else "unknown"
    if not is_warm:
        # Check if it's a studio or background job
        redis = await _get_redis()
        session_data = await redis.get(f"session:{session_id}")
        if session_data:
            try:
                data = json.loads(session_data)
                purpose = data.get(
                    "purpose", "studio"
                )  # Default to studio if not specified
            except Exception:
                purpose = "studio"
        else:
            purpose = "studio"  # Assume studio if no session data

    logger.info(
        f"[POOL_DIAGNOSTIC] CONNECT: session_id={session_id} type=control purpose={purpose} is_warm={is_warm}"
    )

    await registry.register_connection(
        session_id,
        ConnectionType.CONTROL,
        {
            "connected_at": datetime.utcnow().isoformat(),
            "warm_runner": is_warm,
            "purpose": purpose,
        },
    )
    logger.info(
        f"DEBUG_RUNNER: [CONTROL_HANDLER_REGISTERED] session_id={session_id} is_warm={is_warm}"
    )

    # Register message handler with router
    async def handle_incoming_message(payload: Dict[str, Any]) -> None:
        """Handle messages routed to this connection."""
        nonlocal ws_active

        if not ws_active:
            return

        try:
            # Check WebSocket state before sending
            if websocket.client_state != WebSocketState.CONNECTED:
                logger.warning(
                    f"[CONTROL WS] WebSocket not connected, state: {websocket.client_state}"
                )
                ws_active = False
                return

            # Debug logging
            msg_type = payload.get("type") or payload.get("event")
            logger.debug(
                f"[CONTROL WS] Received routed message for {session_id}, type: {msg_type}"
            )

            # IMPORTANT: Don't echo command_status messages back to the runner
            # These are responses FROM the runner, not commands TO the runner
            if msg_type == "command_status":
                return

            # Convert payload to text and send
            if "raw" in payload:
                await websocket.send_text(payload["raw"])
            else:
                await websocket.send_text(json.dumps(payload))

        except WebSocketDisconnect:
            logger.warning(
                f"DEBUG_RUNNER: [CONTROL_HANDLER_DISCONNECT_IN_SEND] session_id={session_id}"
            )
            ws_active = False
            # Unregister the handler if WebSocket is disconnected
            await router.unregister_handler(
                session_id, ConnectionType.CONTROL, handle_incoming_message
            )
            await registry.unregister_connection(session_id, ConnectionType.CONTROL)
        except Exception as e:
            # Check if it's the specific ASGI error
            if "Unexpected ASGI message" in str(
                e
            ) or "WebSocket is not connected" in str(e):
                logger.info(
                    "[CONTROL WS] WebSocket appears to be closed, unregistering handler"
                )
                ws_active = False
                await router.unregister_handler(
                    session_id, ConnectionType.CONTROL, handle_incoming_message
                )
                await registry.unregister_connection(session_id, ConnectionType.CONTROL)

    await router.register_handler(
        session_id, ConnectionType.CONTROL, handle_incoming_message
    )
    logger.info(
        f"DEBUG_RUNNER: [CONTROL_HANDLER_REGISTERED_WITH_ROUTER] session_id={session_id}"
    )
    logger.info(
        f"[POOL_DIAGNOSTIC] HANDLER_REGISTERED: session_id={session_id} type=control"
    )

    # Log success for warm runners
    if session_id.startswith("warm-"):
        logger.info(
            f"[CONTROL WS] ✅ SUCCESS: Warm runner {session_id} connected successfully!"
        )
        logger.info(
            f"[POOL_DIAGNOSTIC] WARM_RUNNER_READY: session_id={session_id} status=connected_successfully"
        )
        logger.info(
            f"[WARM_POOL_DEBUG] WARM_RUNNER_CONNECTED_HANDLER: session_id={session_id}, "
            f"handler_registered=True, registry_registered=True, process_id={registry.process_id}"
        )

        # Add warm runner to the pool
        redis = await _get_redis()

        try:
            # Get runner metadata from Redis (stored by pool_manager when launched)
            # First try to get the task ARN from the session mapping
            task_arn = await redis.get(f"ecs:session:task:{session_id}")

            if task_arn:
                # Extract task ID from ARN
                task_id = task_arn.split("/")[-1] if isinstance(task_arn, str) else None

                # Get metadata from the session info stored by pool_manager
                session_data = await redis.get(f"session:{session_id}")
                runner_metadata = None

                if session_data:
                    try:
                        session_info = json.loads(session_data)
                        runner_metadata = {
                            "sessionId": session_id,
                            "taskArn": task_arn,
                            "devToolsUrl": session_info.get("devToolsUrl", ""),
                            "container_id": task_id,  # Use task ID as container_id
                            "digest": session_info.get("digest", "unknown"),
                        }
                    except Exception:
                        pass
                else:
                    # Create minimal metadata if session data not found
                    runner_metadata = {
                        "sessionId": session_id,
                        "taskArn": task_arn,
                        "devToolsUrl": "",
                        "container_id": task_id,
                        "digest": "unknown",
                    }

                if runner_metadata:
                    # Use centralized pool service to register
                    from backend.app.features.worker.pool_service import (
                        on_control_ws_connected as pool_on_connect,
                    )

                    devtools_url = runner_metadata.get("devToolsUrl", "")
                    digest = runner_metadata.get("digest", "unknown")
                    await pool_on_connect(
                        session_id=session_id,
                        task_arn=task_arn,
                        devtools_url=devtools_url,
                        digest=digest,
                    )
                    logger.info(
                        f"[CONTROL WS] ✅ Registered warm runner {session_id} via pool_service"
                    )

                    # Also update the heartbeat to mark it as healthy
                    await redis.set(
                        f"{RUNNER_HEARTBEAT_KEY}{session_id}",
                        str(time.time()),
                        ex=RUNNER_HEARTBEAT_TTL,
                    )
                    logger.info(
                        f"[POOL_DIAGNOSTIC] HEARTBEAT_UPDATED: session_id={session_id} timestamp={time.time()}"
                    )
            else:
                # Try alternative approach - create minimal metadata and register
                from backend.app.features.worker.pool_service import (
                    on_control_ws_connected as pool_on_connect,
                )

                await pool_on_connect(
                    session_id=session_id,
                    task_arn="unknown",
                    devtools_url="",
                    digest="unknown",
                )
                logger.info(
                    f"[CONTROL WS] ✅ Registered warm runner {session_id} via pool_service (minimal)"
                )

        except Exception:
            import traceback

            traceback.print_exc()

    # Check if we need to provision files (Fargate mode)
    if not settings.LOCAL_DEV:
        provisioned = await _provision_files_to_runner(session_id, websocket)

        if provisioned:
            pass
        else:
            pass

        # Log step fans count before decision
        step_connections = await registry.get_session_connections(session_id)
        step_fans_count = sum(
            1 for c in step_connections if c.connection_type == ConnectionType.STEPS
        )

        if step_fans_count > 0:
            logger.info(
                f"[CONTROL WS] Found {step_fans_count} waiting viewers, starting screencast"
            )
            try:
                await websocket.send_text('{"type":"start_screencast"}')
            except Exception:
                pass

        # NEW: For warm runners, always start screencast immediately in ECS mode
        # This ensures Studio gets frames even before STEPS connection is established
        elif session_id.startswith("warm-"):
            logger.info(
                "[CONTROL WS] Warm runner detected in ECS mode, starting screencast immediately"
            )
            logger.info(
                f"[SCREENCAST_DEBUG] Warm runner {session_id} auto-starting screencast"
            )
            try:
                await websocket.send_text(
                    json.dumps(
                        {
                            "type": "start_screencast",
                            "id": f"start-screen-{session_id}",
                            "params": {
                                "quality": 80,  # WebP quality
                                "everyNthFrame": 1,  # Full frame rate
                                "format": "webp",  # Match frontend expectation
                            },
                        }
                    )
                )
                logger.info(
                    "[CONTROL WS] ✓ Sent immediate start_screencast command to warm runner"
                )
                logger.info(
                    f"[PERF_TIMING] session_id={session_id} step=screencast_sent time={int(time.time() * 1000)} elapsed={int(time.time() * 1000) - connect_time_ms}"
                )

                # Store flag in Redis to track screencast state
                redis = await _get_redis()
                await redis.set(f"screencast:active:{session_id}", "1", ex=3600)

                # Request initial state immediately after screencast
                await websocket.send_text(json.dumps({"type": "get_initial_state"}))
                logger.info(
                    f"[PERF_TIMING] session_id={session_id} step=initial_state_requested time={int(time.time() * 1000)} elapsed={int(time.time() * 1000) - connect_time_ms}"
                )
            except Exception:
                pass
        else:
            logger.info(
                "[CONTROL WS] Not starting screencast: Not warm runner and no STEPS viewers"
            )

    # Schedule a fallback auto-navigate if page remains about:blank shortly after connect
    async def _fallback_auto_navigate_if_blank() -> None:
        try:
            await asyncio.sleep(4)
            redis = await _get_redis()
            # Consider both warm and mapped real session
            mapped_session_id = await redis.get(f"session_mapping:{session_id}")
            candidate_ids = [session_id]
            if mapped_session_id:
                candidate_ids.append(mapped_session_id)

            # Read current_url
            current_url: Optional[str] = None
            for sid in candidate_ids:
                val = await redis.get(f"session:{sid}:current_url")
                if val:
                    current_url = val
                    break

            def _is_blank(u: Optional[str]) -> bool:
                if not u:
                    return True
                s = str(u)
                return s == "about:blank" or s.startswith("about:blank")

            if current_url and not _is_blank(current_url):
                logger.info(
                    "[BROWSER_FALLBACK_NAV] Skipping fallback; current_url present",
                    current_url=current_url,
                    session_id=session_id,
                )
                return

            # Determine target URL from start_url if available
            target_url: Optional[str] = None
            for sid in candidate_ids:
                val = await redis.get(f"session:{sid}:start_url")
                if val:
                    target_url = val
                    break

            if not target_url:
                logger.warning(
                    "[BROWSER_FALLBACK_NAV] No start_url found for fallback",
                    session_id=session_id,
                )
                return

            nav_cmd = {
                "type": "execute",
                "payload": {
                    "verb": "NAVIGATE",
                    "id": f"fallback-nav-{int(time.time() * 1000)}",
                    "args": {
                        "url": target_url,
                        "waitUntil": "domcontentloaded",
                        "timeout": 30000,
                    },
                },
            }

            sent = await router.send_message(
                session_id, ConnectionType.CONTROL, nav_cmd, MessagePriority.HIGH
            )
            logger.info(
                "[BROWSER_FALLBACK_NAV] Sent fallback NAVIGATE",
                session_id=session_id,
                target_url=target_url,
                sent=bool(sent),
            )
        except Exception as e:
            logger.warning(
                f"[BROWSER_FALLBACK_NAV] Failed to execute fallback for {session_id}: {e}"
            )

    # Kick off the fallback watchdog in background
    asyncio.create_task(_fallback_auto_navigate_if_blank())

    # Handle WebSocket messages
    async def handle_ws_messages() -> None:
        """Handle messages from the runner."""
        try:
            while True:
                msg = await websocket.receive_text()

                try:
                    parsed_msg = json.loads(msg)

                    # Handle SESSION_ID acknowledgment from runner
                    if (
                        parsed_msg.get("type") == "SESSION_ID"
                        and parsed_msg.get("status") == "acknowledged"
                    ):
                        real_id = parsed_msg.get(
                            "newSessionId"
                        )  # The new session ID assigned
                        if real_id and session_id.startswith("warm-"):
                            logger.info(
                                f"[CONTROL WS] Runner acknowledged SESSION_ID switch: {session_id} -> {real_id}"
                            )
                            # Register the bidirectional mapping
                            redis = await _get_redis()
                            from backend.app.features.worker.service import (
                                _register_mapping,
                            )

                            await _register_mapping(session_id, real_id, redis)
                            logger.info(
                                "[CONTROL WS] ✅ Registered bidirectional mapping after acknowledgment"
                            )
                        continue

                    # Handle process_recording_event from runner
                    if parsed_msg.get("type") == "process_recording_event":
                        event_data = parsed_msg.get("event")
                        if event_data:
                            processor = await get_recording_processor(session_id)

                            # Convert event data to RecordedEvent
                            event_data_field = event_data.get("data", {})
                            recorded_event = RecordedEvent(
                                type=event_data.get("eventType", ""),
                                timestamp=event_data.get("timestamp", time.time()),
                                target=event_data.get("target", {}),
                                data=event_data_field if event_data_field else None,
                                copyMethod=event_data.get("copyMethod"),
                            )

                            # Process the event
                            try:
                                await processor.process_event(recorded_event)
                                logger.info(
                                    f"[CONTROL WS] Processed recording event: {recorded_event.type}"
                                )
                            except Exception as e:
                                logger.error(
                                    f"[CONTROL WS] Error processing recording event: {e}"
                                )
                                import traceback

                                traceback.print_exc()

                        # Skip normal forwarding for recording events
                        continue

                    # Handle flush_recording_merges from frontend
                    if parsed_msg.get("type") == "flush_recording_merges":
                        processor = await get_recording_processor(session_id)
                        try:
                            await processor.flush_pending_merges()
                        except Exception as e:
                            logger.error(
                                f"[CONTROL WS] Error flushing pending merges: {e}"
                            )
                        # Skip normal forwarding
                        continue

                    # Handle suite variable storage
                    if parsed_msg.get("event") == "suite_variable_store":
                        data = parsed_msg.get("data", {})
                        suite_run_id = data.get("suite_run_id")
                        name = data.get("name")
                        value = data.get("value")

                        if suite_run_id and name and value is not None:
                            try:
                                await set_suite_variable(suite_run_id, name, str(value))
                                logger.info(
                                    f"[CONTROL WS] ✅ Stored suite variable '{name}' = '{str(value)[:50]}{'...' if len(str(value)) > 50 else ''}' for suite {suite_run_id}"
                                )
                            except Exception as e:
                                logger.error(
                                    f"[CONTROL WS] ❌ Error storing suite variable '{name}': {e}"
                                )

                    # Handle AUTH_SAVE_CONTEXT from Studio sessions
                    if parsed_msg.get("event") == "command_status":
                        # Extract fields from top level (not nested under 'data')
                        verb = parsed_msg.get("verb")
                        status = parsed_msg.get("status")
                        store = parsed_msg.get("store", {})

                        # Debug log for AUTH_SAVE_CONTEXT
                        if verb == "AUTH_SAVE_CONTEXT":
                            logger.info(
                                f"[AUTH DEBUG] AUTH_SAVE_CONTEXT command status: status={status}, saved={store.get('saved')}, has_browserContext={bool(store.get('browserContext'))}"
                            )

                        if (
                            verb == "AUTH_SAVE_CONTEXT"
                            and status == "passed"
                            and store.get("saved")
                            and store.get("browserContext")
                        ):
                            logger.info(
                                f"[CONTROL WS] Detected AUTH_SAVE_CONTEXT from Studio session {session_id}"
                            )

                            # Get session metadata to find auth module info
                            redis = await _get_redis()
                            meta_json = await redis.get(f"session:{session_id}")
                            logger.info(
                                f"[AUTH DEBUG] Session metadata for AUTH_SAVE_CONTEXT: exists={bool(meta_json)}"
                            )

                            if meta_json:
                                try:
                                    meta = json.loads(meta_json)
                                    auth_module_id = meta.get("auth_module_id")
                                    org_id = meta.get("org_id")
                                    logger.info(
                                        f"[AUTH DEBUG] AUTH_SAVE_CONTEXT metadata: auth_module_id={auth_module_id}, org_id={org_id}"
                                    )

                                    if auth_module_id and org_id:
                                        # Save the Studio auth context
                                        from backend.app.core.db import get_db
                                        from backend.app.features.runs.service import (
                                            save_studio_auth_context_async,
                                        )

                                        # Need to create a DB session
                                        db = next(get_db())
                                        try:
                                            logger.info(
                                                f"[AUTH DEBUG] Saving auth context via AUTH_SAVE_CONTEXT for auth_module_id={auth_module_id}"
                                            )
                                            success = (
                                                await save_studio_auth_context_async(
                                                    db,
                                                    session_id,
                                                    auth_module_id,
                                                    org_id,
                                                    store["browserContext"],
                                                )
                                            )
                                            if success:
                                                logger.info(
                                                    f"[CONTROL WS] ✅ Saved Studio auth context for auth module {auth_module_id}"
                                                )
                                            else:
                                                logger.error(
                                                    "[CONTROL WS] ❌ Failed to save Studio auth context"
                                                )
                                        finally:
                                            db.close()
                                    else:
                                        logger.warning(
                                            f"[CONTROL WS] Missing auth_module_id ({auth_module_id}) or org_id ({org_id}) in session metadata"
                                        )

                                except Exception as e:
                                    logger.error(
                                        f"[CONTROL WS] Error processing AUTH_SAVE_CONTEXT: {e}"
                                    )
                                    import traceback

                                    traceback.print_exc()

                    # Check for successful auth navigation after ANY command that results in navigation
                    if (
                        parsed_msg.get("event") == "command_status"
                        and parsed_msg.get("status") == "passed"
                    ):
                        store = parsed_msg.get("store", {})
                        current_url = store.get("url", "")

                        # Debug logging for auth context auto-save
                        logger.info(
                            f"[AUTH DEBUG] Command status received: verb={parsed_msg.get('verb')}, status={parsed_msg.get('status')}, has_url={bool(current_url)}"
                        )
                        if current_url:
                            logger.info(
                                f"[AUTH DEBUG] Current URL after command: {current_url}"
                            )

                        # Only proceed if we have a URL (indicating navigation occurred)
                        if current_url:
                            # Check if this is a successful auth redirect
                            redis = await _get_redis()
                            meta_json = await redis.get(f"session:{session_id}")
                            logger.info(
                                f"[AUTH DEBUG] Session metadata exists: {bool(meta_json)}"
                            )

                            if meta_json:
                                try:
                                    meta = json.loads(meta_json)
                                    auth_module_id = meta.get("auth_module_id")
                                    org_id = meta.get("org_id")
                                    logger.info(
                                        f"[AUTH DEBUG] Session metadata: auth_module_id={auth_module_id}, org_id={org_id}"
                                    )

                                    if auth_module_id and org_id:
                                        # Get auth module details to check expected redirect
                                        from backend.app.core.db import get_db
                                        from backend.app.features.tests.crud import (
                                            get_test_case,
                                        )

                                        db = next(get_db())
                                        try:
                                            auth_module = get_test_case(
                                                db, auth_module_id
                                            )
                                            if auth_module:
                                                logger.info(
                                                    f"[AUTH DEBUG] Auth module found: expected_redirect_url='{auth_module.expected_redirect_url}'"
                                                )
                                                if auth_module.expected_redirect_url:
                                                    # Check if we've reached the expected redirect URL
                                                    logger.info(
                                                        f"[AUTH DEBUG] Checking if '{auth_module.expected_redirect_url}' is in '{current_url}'"
                                                    )
                                                    if (
                                                        auth_module.expected_redirect_url
                                                        in current_url
                                                    ):
                                                        logger.info(
                                                            f"[CONTROL WS] ✅ Detected successful auth redirect to {current_url} after {parsed_msg.get('verb')} command"
                                                        )
                                                        logger.info(
                                                            f"[CONTROL WS] Auto-saving auth context for auth module {auth_module_id}"
                                                        )

                                                        # Request browser context from runner
                                                        context_request = {
                                                            "type": "get_browser_context",
                                                            "id": f"auth-context-{session_id}",
                                                        }
                                                        await router.send_message(
                                                            session_id,
                                                            ConnectionType.CONTROL,
                                                            context_request,
                                                            MessagePriority.HIGH,
                                                        )
                                                        logger.info(
                                                            "[AUTH DEBUG] Sent get_browser_context request to runner"
                                                        )
                                                    else:
                                                        logger.info(
                                                            "[AUTH DEBUG] URL doesn't match expected redirect"
                                                        )
                                                else:
                                                    logger.info(
                                                        "[AUTH DEBUG] Auth module has no expected_redirect_url set"
                                                    )
                                            else:
                                                logger.warning(
                                                    f"[AUTH DEBUG] Auth module {auth_module_id} not found in database"
                                                )
                                        finally:
                                            db.close()
                                    else:
                                        logger.info(
                                            "[AUTH DEBUG] Missing auth_module_id or org_id in session metadata"
                                        )

                                except Exception as e:
                                    logger.error(
                                        f"[CONTROL WS] Error checking auth navigation: {e}"
                                    )
                                    import traceback

                                    traceback.print_exc()

                    # Handle browser context response for auto-save
                    if parsed_msg.get("event") == "browser_context_response":
                        context_data = parsed_msg.get("browserContext")
                        request_id = parsed_msg.get("id", "")

                        logger.info(
                            f"[AUTH DEBUG] Received browser_context_response: request_id={request_id}, has_context={bool(context_data)}"
                        )

                        if context_data and request_id.startswith("auth-context-"):
                            logger.info(
                                f"[AUTH DEBUG] Processing auth context auto-save for request {request_id}"
                            )

                            # Get session metadata to find auth module info
                            redis = await _get_redis()
                            meta_json = await redis.get(f"session:{session_id}")
                            if meta_json:
                                try:
                                    meta = json.loads(meta_json)
                                    auth_module_id = meta.get("auth_module_id")
                                    org_id = meta.get("org_id")

                                    if auth_module_id and org_id:
                                        # Save the Studio auth context
                                        from backend.app.core.db import get_db
                                        from backend.app.features.runs.service import (
                                            save_studio_auth_context_async,
                                        )

                                        db = next(get_db())
                                        try:
                                            logger.info(
                                                f"[AUTH DEBUG] Calling save_studio_auth_context for auth_module_id={auth_module_id}, org_id={org_id}"
                                            )
                                            success = (
                                                await save_studio_auth_context_async(
                                                    db,
                                                    session_id,
                                                    auth_module_id,
                                                    org_id,
                                                    context_data,
                                                )
                                            )
                                            if success:
                                                logger.info(
                                                    f"[CONTROL WS] ✅ Auto-saved Studio auth context for auth module {auth_module_id}"
                                                )
                                            else:
                                                logger.error(
                                                    "[CONTROL WS] ❌ Failed to auto-save Studio auth context"
                                                )
                                        finally:
                                            db.close()
                                    else:
                                        logger.warning(
                                            f"[AUTH DEBUG] Cannot save - missing auth_module_id ({auth_module_id}) or org_id ({org_id})"
                                        )

                                except Exception as e:
                                    logger.error(
                                        f"[CONTROL WS] Error auto-saving auth context: {e}"
                                    )
                                    import traceback

                                    traceback.print_exc()

                    # Debug ai_substep messages
                    if parsed_msg.get("type") == "ai_substep":
                        logger.info(
                            f"[CONTROL WS] Received ai_substep message from runner - session_id: {session_id}, stepId: {parsed_msg.get('stepId')}, substep_type: {parsed_msg.get('substep', {}).get('type')}, substep_status: {parsed_msg.get('substep', {}).get('status')}, substep_content: {parsed_msg.get('substep', {}).get('content', '')[:50]}..."
                        )
                        # Additional debug info
                        logger.debug(
                            f"[CONTROL WS] ai_substep raw message structure: {json.dumps(parsed_msg)[:200]}..."
                        )

                    # Normalize runner-protocol → legacy
                    t = parsed_msg.get("type") or parsed_msg.get("event")

                    # Persist URL updates from runner-v2 control channel so backend can verify navigation
                    if t == "url":
                        try:
                            href = parsed_msg.get("href") or parsed_msg.get("url")
                            if href:
                                redis = await _get_redis()
                                # Save for the originating session (could be warm-...)
                                await redis.set(
                                    f"session:{session_id}:current_url", href, ex=300
                                )
                                # Also save for mapped real session, if any
                                mapped_session_id = await redis.get(
                                    f"session_mapping:{session_id}"
                                )
                                if mapped_session_id:
                                    await redis.set(
                                        f"session:{mapped_session_id}:current_url",
                                        href,
                                        ex=300,
                                    )
                                logger.info(
                                    f"[CONTROL WS] Stored current_url for session={session_id} mapped={mapped_session_id} href={href}"
                                )
                        except Exception as e:
                            logger.warning(
                                f"[CONTROL WS] Failed to persist current_url for {session_id}: {e}"
                            )
                    if t == "runner.screencastFrame":
                        parsed_msg = {
                            "event": "frame",
                            "data": parsed_msg.get("data"),
                            "metadata": parsed_msg.get("metadata"),
                            "timestamp": parsed_msg.get("timestamp"),
                        }
                    elif t == "runner.domSnapshot":
                        parsed_msg = {
                            "event": "domSnapshot",
                            "html": parsed_msg.get("html"),
                            "url": parsed_msg.get("url"),
                            "timestamp": parsed_msg.get("timestamp"),
                        }

                    # Remove stale `type` if we produced `event`
                    if "event" in parsed_msg and "type" in parsed_msg:
                        parsed_msg.pop("type", None)

                    # Replace `msg` so the fan-forwarding uses the legacy-friendly payload
                    msg = json.dumps(parsed_msg)

                    # WARM POOL FIX: Check if we need to send to a mapped session
                    # The runner might be connected with a warm pool ID but Studio expects the real session ID
                    target_session_id = session_id
                    all_target_sessions = [
                        session_id
                    ]  # List of all sessions to check for viewers

                    # Log frame routing decision
                    # if parsed_msg.get("event") == "frame":
                    #         f"[FRAME_ROUTING] Processing frame from session: {session_id}"
                    #     )

                    # Check if there's a mapping for this session
                    mapping_key = f"session_mapping:{session_id}"
                    redis = await _get_redis()
                    mapped_session_id = await redis.get(mapping_key)
                    if mapped_session_id:
                        logger.info(
                            f"[CONTROL WS] Found session mapping: {session_id} -> {mapped_session_id}"
                        )
                        target_session_id = mapped_session_id
                        all_target_sessions.append(mapped_session_id)
                        # if parsed_msg.get("event") == "frame":
                        #         f"[FRAME_ROUTING] Redis mapping found: {session_id} -> {mapped_session_id}"
                        #     )

                    # Send to all step fans via router
                    # WARM POOL FIX: Check for STEPS connections on ALL possible session IDs
                    has_steps_viewers = False
                    steps_viewers = []

                    # Check all possible target sessions (original + mapped)
                    for check_session_id in all_target_sessions:
                        step_conns = await registry.get_session_connections(
                            check_session_id
                        )
                        session_steps = [
                            c
                            for c in step_conns
                            if c.connection_type == ConnectionType.STEPS
                        ]
                        if session_steps:
                            has_steps_viewers = True
                            steps_viewers.extend(session_steps)
                            target_session_id = (
                                check_session_id  # Use the session that has viewers
                            )
                            # if parsed_msg.get("event") == "frame":
                            #         f"[FRAME_ROUTING] Found {len(session_steps)} STEPS viewers on {check_session_id}"
                            #     )
                            break

                    # Debug logging for frame forwarding issues
                    if parsed_msg.get("event") == "frame":
                        #     f"[FRAME_ROUTING] Frame received for session {session_id}"
                        # )

                        # NEW: Check router's local handlers directly instead of registry
                        # This avoids registry race conditions or lookup failures
                        key = f"{target_session_id}:{ConnectionType.STEPS.value}"
                        if key in router._local_handlers:
                            target_steps_viewers = len(router._local_handlers[key])
                        else:
                            target_steps_viewers = 0

                        #     f"[FRAME_ROUTING] STEPS connections on target: {target_steps_viewers}"
                        # )

                        if target_steps_viewers == 0:
                            # Log why no viewers
                            # Note: This is debugging code - accessing private _connections for diagnostics
                            all_conns = list(registry._connections.values())
                            [
                                c
                                for c in all_conns
                                if c.connection_type == ConnectionType.STEPS
                            ]
                            #     f"[FRAME_ROUTING] Total STEPS connections in system: {len(all_steps)}"
                            # )
                            # for conn in all_steps[:3]:
                            #         f"[FRAME_ROUTING]   - Session: {conn.session_id}, Process: {conn.process_id}"
                            #     )

                    # If we have a mapping and no viewers on target, also check the original session
                    if (
                        not has_steps_viewers
                        and mapped_session_id
                        and session_id != target_session_id
                    ):
                        # if parsed_msg.get("event") == "frame":
                        #         f"[FRAME_ROUTING] No viewers on mapped session, checking original session {session_id}"
                        #     )
                        original_step_conns = await registry.get_session_connections(
                            session_id
                        )
                        has_steps_viewers = any(
                            c.connection_type == ConnectionType.STEPS
                            for c in original_step_conns
                        )
                        if has_steps_viewers:
                            #     f"[CONTROL WS] Found STEPS viewers on original session {session_id}"
                            # )
                            # if parsed_msg.get("event") == "frame":
                            #         "[FRAME_ROUTING] ✓ Found viewers on original session, will forward there"
                            #     )
                            # Use the original session ID for forwarding
                            target_session_id = session_id
                        elif parsed_msg.get("event") == "frame":
                            logger.info(
                                f"[CONTROL WS] No STEPS viewers found on original session {session_id} either"
                            )

                    # ADDITIONAL FIX: For warm pool sessions, check if this warm session maps to a real session
                    if not has_steps_viewers and session_id.startswith("warm-"):
                        # This is a warm pool runner, check if it has a session mapping
                        # Check the router's session mappings (warm -> real)
                        mapped_real_session = router._session_mappings.get(session_id)

                        if parsed_msg.get("event") in [
                            "frame",
                            "auth_validation_status",
                        ]:
                            logger.info(
                                f"[CONTROL WS] Checking router mapping for warm pool {session_id}: {mapped_real_session}"
                            )

                        if mapped_real_session:
                            # Check if the real session has STEPS viewers
                            real_step_conns = await registry.get_session_connections(
                                mapped_real_session
                            )
                            if any(
                                c.connection_type == ConnectionType.STEPS
                                for c in real_step_conns
                            ):
                                has_steps_viewers = True
                                target_session_id = mapped_real_session
                                logger.info(
                                    f"[CONTROL WS] Found STEPS viewers on mapped real session {mapped_real_session}"
                                )
                        else:
                            # Also check registry's reverse mappings as fallback
                            mapped_real_sessions = registry._reverse_mappings.get(
                                session_id, set()
                            )
                            if (
                                parsed_msg.get("event") == "frame"
                                and mapped_real_sessions
                            ):
                                logger.info(
                                    f"[CONTROL WS] Checking registry reverse mappings: {mapped_real_sessions}"
                                )

                            for real_session_id in mapped_real_sessions:
                                real_step_conns = (
                                    await registry.get_session_connections(
                                        real_session_id
                                    )
                                )
                                if any(
                                    c.connection_type == ConnectionType.STEPS
                                    for c in real_step_conns
                                ):
                                    has_steps_viewers = True
                                    target_session_id = real_session_id
                                    logger.info(
                                        f"[CONTROL WS] Found STEPS viewers on mapped real session {real_session_id}"
                                    )
                                    break

                    if has_steps_viewers:
                        # if parsed_msg.get("event") == "frame":
                        #         f"[FRAME_ROUTING] ✓ Forwarding frame to STEPS viewers on session: {target_session_id}"
                        #     )
                        await router.send_message(
                            target_session_id,  # Use the session ID where viewers are connected
                            ConnectionType.STEPS,
                            {"raw": msg},
                            MessagePriority.HIGH,
                        )
                        # Debug log for ai_substep messages
                        if parsed_msg.get("type") == "ai_substep":
                            logger.info(
                                f"[CONTROL WS] Forwarded ai_substep to STEPS viewers on {target_session_id}"
                            )
                            logger.info(
                                f"[CONTROL WS] Number of STEPS viewers: {len([c for c in step_conns if c.connection_type == ConnectionType.STEPS])}"
                            )
                        # Debug log for auth_validation_status messages
                        elif parsed_msg.get("event") == "auth_validation_status":
                            logger.info(
                                f"[CONTROL WS] Forwarded auth_validation_status to STEPS viewers on {target_session_id}: authValid={parsed_msg.get('authValid')}"
                            )
                        # Debug log instead of spam
                        # elif parsed_msg.get("event") == "heartbeat":
                        #     # Don't log heartbeats to reduce noise
                        #     pass
                        # else:
                        #         f"[CONTROL WS] Forwarded {parsed_msg.get('event', 'message')} to STEPS viewers on {target_session_id}"
                        #     )
                    else:
                        # Log when ai_substep messages are not forwarded
                        if parsed_msg.get("type") == "ai_substep":
                            logger.warning(
                                f"[CONTROL WS] WARNING: ai_substep NOT forwarded - no STEPS viewers found for session {target_session_id}"
                            )
                            logger.info(
                                f"[CONTROL WS] Session mapping: {session_id} -> {target_session_id if target_session_id != session_id else 'No mapping'}"
                            )
                        # Log when auth_validation_status messages are not forwarded
                        elif parsed_msg.get("event") == "auth_validation_status":
                            logger.warning(
                                f"[CONTROL WS] WARNING: auth_validation_status NOT forwarded - no STEPS viewers found for session {target_session_id}"
                            )
                            logger.info(
                                f"[CONTROL WS] Session mapping: {session_id} -> {target_session_id if target_session_id != session_id else 'No mapping'}"
                            )
                        # Log when frames are not forwarded due to no viewers
                        # if parsed_msg.get("event") == "frame":
                        #         f"[CONTROL WS] WARNING: Frame NOT forwarded - no STEPS viewers found for session {target_session_id}"
                        #     )
                        #         f"[CONTROL WS] Session mapping: {session_id} -> {target_session_id if mapped_session_id else 'No mapping'}"
                        #     )

                    # Handle heartbeat responses to update runner health
                    if parsed_msg.get("event") == "heartbeat_response":
                        logger.info(
                            f"DEBUG_RUNNER: [HEARTBEAT_RESPONSE_RECEIVED] session_id={session_id} runner_session_id={parsed_msg.get('sessionId', session_id)}"
                        )
                        logger.info(
                            f"[POOL_DIAGNOSTIC] HEARTBEAT_RESPONSE: session_id={session_id} runner_session_id={parsed_msg.get('sessionId', session_id)}"
                        )
                        # CRITICAL FIX: For warm runners that have been mapped to a new session,
                        # we need to update the heartbeat under the ORIGINAL warm runner ID,
                        # not the current session ID. This prevents cleanup from thinking
                        # the warm runner is dead.
                        runner_session_id = parsed_msg.get("sessionId", session_id)
                        redis = await _get_redis()

                        # Check if this is a mapped warm runner session
                        session_meta_json = await redis.get(
                            f"session:{runner_session_id}"
                        )
                        if session_meta_json:
                            session_meta = json.loads(session_meta_json)
                            warm_runner_id = session_meta.get("warm_runner_id")
                            if warm_runner_id:
                                # Update heartbeat under the original warm runner ID
                                heartbeat_time = time.time()
                                await redis.set(
                                    f"{RUNNER_HEARTBEAT_KEY}{warm_runner_id}",
                                    str(heartbeat_time),
                                    ex=RUNNER_HEARTBEAT_TTL,
                                )
                                logger.info(
                                    f"DEBUG_RUNNER: [HEARTBEAT_UPDATED_WARM] session_id={runner_session_id} warm_id={warm_runner_id} timestamp={heartbeat_time} ttl={RUNNER_HEARTBEAT_TTL}"
                                )
                                logger.info(
                                    f"[CONTROL WS] Updated heartbeat for warm runner {warm_runner_id} (mapped from {runner_session_id})"
                                )

                                # Also refresh the connection registry TTL for the warm runner
                                await registry.heartbeat_connection(
                                    warm_runner_id, ConnectionType.CONTROL
                                )

                                # Don't forward heartbeat responses to avoid noise
                                continue

                        # Regular runner - update under its own session ID
                        heartbeat_time = time.time()
                        await redis.set(
                            f"{RUNNER_HEARTBEAT_KEY}{runner_session_id}",
                            str(heartbeat_time),
                            ex=RUNNER_HEARTBEAT_TTL,
                        )
                        logger.info(
                            f"DEBUG_RUNNER: [HEARTBEAT_UPDATED_REGULAR] session_id={runner_session_id} timestamp={heartbeat_time} ttl={RUNNER_HEARTBEAT_TTL}"
                        )

                        # Also refresh the connection registry TTL
                        await registry.heartbeat_connection(
                            runner_session_id, ConnectionType.CONTROL
                        )

                        # Don't forward heartbeat responses to avoid noise
                        continue

                    # Store command_status responses for late-joining step fans
                    if parsed_msg.get("event") == "command_status":
                        action_id = parsed_msg.get("actionId") or parsed_msg.get(
                            "id", "unknown"
                        )
                        redis_key = f"pending_response:{session_id}:{action_id}"
                        redis = await _get_redis()
                        await redis.set(redis_key, msg, ex=60)

                        # IMPORTANT: Also route command_status to control channel handlers
                        # This is needed for AI_NL execution where RunnerProxy is waiting for responses
                        logger.debug(
                            "[CONTROL WS DEBUG] About to route command_status to CONTROL handlers:"
                        )

                        try:
                            message_id = await router.send_message(
                                session_id,
                                ConnectionType.CONTROL,
                                parsed_msg,
                                MessagePriority.HIGH,
                            )
                            logger.info(
                                f"[CONTROL WS] Routed command_status to control handlers for session {session_id}, message_id={message_id}"
                            )
                        except Exception as e:
                            logger.error(
                                f"[CONTROL WS ERROR] Failed to route command_status: {e}"
                            )
                            import traceback

                            traceback.print_exc()

                except json.JSONDecodeError:
                    pass

        except WebSocketDisconnect:
            logger.info(
                f"DEBUG_RUNNER: [CONTROL_HANDLER_NORMAL_DISCONNECT] session_id={session_id}"
            )
            logger.info(
                f"[POOL_DIAGNOSTIC] NORMAL_DISCONNECT: session_id={session_id} type=control reason=websocket_disconnect"
            )
            logger.info(
                f"[CONTROL WS] Agent WebSocket disconnected normally for {session_id}"
            )
        except Exception:
            import traceback

            traceback.print_exc()

    # Start heartbeat task
    heartbeat_task = None

    async def send_heartbeat() -> None:
        """Send periodic heartbeats to keep the runner marked as alive."""
        logger.info(f"DEBUG_RUNNER: [HEARTBEAT_TASK_STARTED] session_id={session_id}")
        nonlocal ws_active

        # CRITICAL: Send initial heartbeat immediately for warm pool runners
        if is_warm:
            try:
                redis = await _get_redis()
                heartbeat_key = f"{RUNNER_HEARTBEAT_KEY}{session_id}"
                heartbeat_time = time.time()
                await redis.set(
                    heartbeat_key,
                    str(heartbeat_time),
                    ex=RUNNER_HEARTBEAT_TTL,
                )
                logger.info(
                    f"DEBUG_RUNNER: [INITIAL_HEARTBEAT_WARM] session_id={session_id} timestamp={heartbeat_time}"
                )
                logger.info(
                    f"[CONTROL WS] Sent initial heartbeat for warm runner {session_id}"
                )
            except Exception as e:
                logger.error(f"Failed to send initial heartbeat: {e}")

        while ws_active:
            try:
                await asyncio.sleep(30)  # Send heartbeat every 30 seconds

                # Check if we should still be running
                if not ws_active:
                    break  # type: ignore[unreachable]

                # Update heartbeat in Redis
                redis = await _get_redis()

                # CRITICAL FIX: Check if this is a warm runner and use the original ID
                session_meta_json = await redis.get(f"session:{session_id}")
                heartbeat_session_id = session_id
                warm_runner_id = None  # Initialize to None
                if session_meta_json:
                    session_meta = json.loads(session_meta_json)
                    warm_runner_id = session_meta.get("warm_runner_id")
                    if warm_runner_id:
                        heartbeat_session_id = warm_runner_id

                heartbeat_key = f"{RUNNER_HEARTBEAT_KEY}{heartbeat_session_id}"
                heartbeat_time = time.time()
                logger.info(
                    f"DEBUG_RUNNER: [HEARTBEAT_WRITE] session_id={session_id} heartbeat_session_id={heartbeat_session_id} warm_runner_id={warm_runner_id} timestamp={heartbeat_time}"
                )
                logger.info(
                    f"[BACKEND_RUNNER_LOGS] Writing heartbeat - session_id: {session_id}, warm_runner_id: {warm_runner_id}, heartbeat_key: {heartbeat_key}"
                )

                await redis.set(
                    heartbeat_key,
                    str(heartbeat_time),
                    ex=RUNNER_HEARTBEAT_TTL,
                )

                # Send heartbeat message to runner only if still connected
                if ws_active and websocket.client_state == WebSocketState.CONNECTED:
                    try:
                        await websocket.send_text(
                            json.dumps({"type": "heartbeat", "timestamp": time.time()})
                        )
                    except WebSocketDisconnect:
                        logger.warning(
                            f"DEBUG_RUNNER: [HEARTBEAT_WEBSOCKET_DISCONNECTED] session_id={session_id}"
                        )
                        ws_active = False
                        break
                    except Exception as e:
                        if "WebSocket is not connected" in str(
                            e
                        ) or "Unexpected ASGI message" in str(e):
                            ws_active = False
                            break
                        else:
                            logger.error(f"Heartbeat error: {e}")
                else:
                    break

            except asyncio.CancelledError:
                break
            except Exception as e:
                # Handle Redis connection errors specifically
                if "Too many connections" in str(e):
                    # Wait longer before retrying
                    await asyncio.sleep(60)
                else:
                    logger.error(f"Heartbeat task error: {e}")
                if not ws_active:
                    break

    # Start heartbeat task
    heartbeat_task = asyncio.create_task(send_heartbeat())

    # Get queued messages if any
    queued_messages = await registry.get_queued_messages(
        session_id, ConnectionType.CONTROL
    )
    for msg in queued_messages:
        try:
            await websocket.send_text(json.dumps(msg))
        except Exception as e:
            logger.error(f"Error sending queued message: {e}")

    # Run handlers concurrently with better error handling
    ws_task = asyncio.create_task(handle_ws_messages())

    try:
        # Wait for either task to complete
        done, pending = await asyncio.wait(
            [ws_task, heartbeat_task], return_when=asyncio.FIRST_COMPLETED
        )

        # Cancel any pending tasks
        for task in pending:
            task.cancel()
            try:
                await task
            except asyncio.CancelledError:
                pass

    except Exception as e:
        logger.error(f"Error in control handler: {e}")
    finally:
        # Mark as inactive
        ws_active = False
        logger.info(
            f"DEBUG_RUNNER: [CONTROL_HANDLER_CLEANUP_START] session_id={session_id}"
        )

        # Cancel heartbeat task
        if heartbeat_task and not heartbeat_task.done():
            logger.info(
                f"DEBUG_RUNNER: [HEARTBEAT_TASK_CANCELLING] session_id={session_id}"
            )
            heartbeat_task.cancel()
            try:
                await heartbeat_task
            except asyncio.CancelledError:
                logger.info(
                    f"DEBUG_RUNNER: [HEARTBEAT_TASK_CANCELLED] session_id={session_id}"
                )
                pass

        # Unregister handlers only if still registered
        try:
            await router.unregister_handler(
                session_id, ConnectionType.CONTROL, handle_incoming_message
            )
            logger.info(
                f"DEBUG_RUNNER: [CONTROL_HANDLER_UNREGISTERED_FROM_ROUTER] session_id={session_id}"
            )
        except Exception as e:
            logger.error(
                f"DEBUG_RUNNER: [CONTROL_HANDLER_UNREGISTER_ERROR] session_id={session_id} error={str(e)}"
            )

        # Unregister from registry only if still registered
        try:
            # Get connection info before unregistering
            conn_info = await registry.get_connection_info(
                session_id, ConnectionType.CONTROL
            )
            purpose = (
                conn_info.metadata.get("purpose", "unknown") if conn_info else "unknown"
            )
            is_warm = session_id.startswith("warm-")

            logger.info(
                f"[POOL_DIAGNOSTIC] DISCONNECT: session_id={session_id} type=control purpose={purpose} is_warm={is_warm}"
            )

            await registry.unregister_connection(session_id, ConnectionType.CONTROL)
            logger.info(
                f"DEBUG_RUNNER: [CONTROL_CONNECTION_UNREGISTERED] session_id={session_id}"
            )
        except Exception as e:
            logger.error(
                f"DEBUG_RUNNER: [CONTROL_CONNECTION_UNREGISTER_ERROR] session_id={session_id} error={str(e)}"
            )

        # Remove warm runner from pool on disconnect
        if session_id.startswith("warm-"):
            logger.info(
                f"[CONTROL WS] Removing disconnected warm runner {session_id} from pool"
            )
            logger.info(
                f"[POOL_DIAGNOSTIC] WARM_RUNNER_REMOVING: session_id={session_id} reason=disconnected"
            )
            logger.info(
                f"[WARM_POOL_DEBUG] WARM_RUNNER_CLEANUP_START: session_id={session_id}, "
                f"reason='websocket_disconnect'"
            )
            try:
                redis = await _get_redis()

                # Centralize cleanup via pool service
                from backend.app.features.worker.pool_service import retire

                await retire(session_id)
                logger.info(
                    f"[CONTROL WS] ✅ Retired warm runner {session_id} via pool_service"
                )

                # Clean up heartbeat key
                await redis.delete(f"runner:heartbeat:{session_id}")
                logger.info(
                    f"[WARM_POOL_DEBUG] WARM_RUNNER_HEARTBEAT_DELETED: session_id={session_id}"
                )

                # CRITICAL: Stop the ECS task when warm runner disconnects
                # This prevents zombie tasks from accumulating in ECS
                task_arn = await redis.get(f"ecs:session:task:{session_id}")
                if task_arn:
                    try:
                        import boto3

                        ecs_client = boto3.client(
                            "ecs", region_name=settings.AWS_ECS_REGION
                        )
                        ecs_client.stop_task(
                            cluster=settings.CLUSTER,
                            task=task_arn,
                            reason="Warm runner disconnected from WebSocket",
                        )
                        logger.info(
                            f"[CONTROL WS] ✅ Stopped ECS task {task_arn[:12]}... for disconnected warm runner {session_id}"
                        )
                        logger.info(
                            f"[POOL_DIAGNOSTIC] ECS_TASK_STOPPED: session_id={session_id} task_arn={task_arn} reason=websocket_disconnect"
                        )
                        logger.info(
                            f"[WARM_POOL_DEBUG] ECS_TASK_CLEANUP: session_id={session_id}, "
                            f"task_arn={task_arn}, status=stopped"
                        )
                    except Exception as ecs_error:
                        logger.error(
                            f"[CONTROL WS] ❌ Failed to stop ECS task for {session_id}: {ecs_error}"
                        )
                        logger.error(
                            f"[WARM_POOL_DEBUG] ECS_TASK_CLEANUP_ERROR: session_id={session_id}, "
                            f"task_arn={task_arn}, error={str(ecs_error)}"
                        )
                else:
                    logger.warning(
                        f"[CONTROL WS] ⚠️ No task ARN found for warm runner {session_id}, cannot stop ECS task"
                    )
                    logger.warning(
                        f"[WARM_POOL_DEBUG] NO_TASK_ARN: session_id={session_id}, "
                        f"redis_key=ecs:session:task:{session_id}"
                    )

            except Exception as e:
                logger.error(
                    f"[WARM_POOL_DEBUG] WARM_RUNNER_CLEANUP_ERROR: session_id={session_id}, "
                    f"error={str(e)}"
                )

        # Clean up any session mappings
        if session_id.startswith("warm-"):
            # Check for reverse mappings
            reverse_key = f"session_mapping_reverse:{session_id}"
            redis = await _get_redis()
            mapped_sessions = await cast(Any, redis.smembers(reverse_key))
            if mapped_sessions:
                logger.info(
                    f"DEBUG_RUNNER: [CLEANUP_SESSION_MAPPINGS] session_id={session_id} mapped_sessions={list(mapped_sessions)}"
                )
            for mapped_id in mapped_sessions:
                await router.unregister_session_mapping(session_id)
                logger.info(
                    f"DEBUG_RUNNER: [SESSION_MAPPING_CLEANED] warm_id={session_id} consumer_id={mapped_id}"
                )

                # Also unregister the duplicate control connection for the mapped session
                await registry.unregister_connection(mapped_id, ConnectionType.CONTROL)
                logger.info(
                    f"DEBUG_RUNNER: [DUPLICATE_CONNECTION_CLEANED] session_id={mapped_id}"
                )
                logger.info(
                    f"[CONTROL WS] Cleaned up duplicate control connection for {mapped_id}"
                )

        # Clean up Redis keys
        redis = await _get_redis()
        await redis.delete(
            f"{RUNNER_HEARTBEAT_KEY}{session_id}", f"runner:meta:{session_id}"
        )

        # Clean up screencast active flag
        redis = await _get_redis()
        await redis.delete(f"screencast:active:{session_id}")

        logger.info(
            f"DEBUG_RUNNER: [CONTROL_HANDLER_CLEANUP_COMPLETE] session_id={session_id}"
        )


async def handle_steps_websocket(websocket: WebSocket, session_id: str) -> None:
    """
    Handle WebSocket connections for the steps channel with horizontal scaling support.

    Args:
        websocket: The WebSocket connection
        session_id: The session ID
    """
    import time  # Import at function level to avoid any potential conflicts

    logger.info(
        f"DEBUG_RUNNER: [STEPS_HANDLER_START] session_id={session_id} process_id={registry.process_id} websocket_state={websocket.client_state}"
    )
    logger.info(
        f"[PERF_TIMING] session_id={session_id} step=backend_steps_ws_connected time={int(time.time() * 1000)} elapsed=0"
    )

    # Accept the connection first (required by WebSocket protocol)
    # Check if already accepted to avoid double-accept error
    if websocket.client_state == WebSocketState.CONNECTING:
        await websocket.accept()
    elif websocket.client_state != WebSocketState.CONNECTED:
        return

    # Check if control connection exists
    control_conn = await registry.get_connection_info(
        session_id, ConnectionType.CONTROL
    )

    logger.info(
        f"[STEPS_HANDLER_DEBUG] INITIAL_CHECK: session_id={session_id}, "
        f"direct_control_conn_exists={control_conn is not None}"
    )

    if not control_conn:
        # Check for warm pool mapping (reverse lookup)
        redis = await _get_redis()
        # Check if this session is mapped FROM a warm runner
        reverse_key = f"session_mapping_reverse:{session_id}"
        warm_ids = await cast(Any, redis.smembers(reverse_key))

        logger.info(
            f"[STEPS_HANDLER_DEBUG] REVERSE_LOOKUP: session_id={session_id}, "
            f"reverse_key={reverse_key}, warm_ids={list(warm_ids) if warm_ids else []}, "
            f"warm_ids_count={len(warm_ids) if warm_ids else 0}"
        )

        if warm_ids:
            # Try each warm ID to find an active control connection
            for warm_id in warm_ids:
                warm_control_conn = await registry.get_connection_info(
                    warm_id, ConnectionType.CONTROL
                )
                logger.info(
                    f"[STEPS_HANDLER_DEBUG] WARM_CHECK: session_id={session_id}, "
                    f"checking_warm_id={warm_id}, "
                    f"has_control_conn={warm_control_conn is not None}"
                )
                if warm_control_conn:
                    control_conn = warm_control_conn
                    logger.info(
                        f"[STEPS WS] Found control connection via warm runner {warm_id}"
                    )
                    break
        else:
            logger.info(
                f"[STEPS_HANDLER_DEBUG] NO_REVERSE_MAPPING: session_id={session_id}, "
                f"reverse_key={reverse_key} has no members"
            )

    # If still no control connection, check if this is a proxy session
    if not control_conn:
        # Check if this is a proxy session before rejecting
        proxy_session = await proxy_manager.get_proxy_for_session(session_id)

        logger.info(
            f"[STEPS_HANDLER_DEBUG] FINAL_CHECK: session_id={session_id}, "
            f"has_control_conn={control_conn is not None}, "
            f"is_proxy_session={proxy_session is not None}"
        )

        if not proxy_session:
            logger.error(
                f"[STEPS_HANDLER_DEBUG] CLOSING: session_id={session_id}, "
                f"reason='no control connection ready and not a proxy session'"
            )
            logger.info(
                f"[STEPS WS] Closing connection for {session_id} - no control connection ready and not a proxy session"
            )
            await websocket.close(code=4401, reason="No control connection ready")
            return
        else:
            logger.info(
                f"[STEPS WS] No control connection for {session_id}, but this is a proxy session - continuing"
            )

    # Register connection in registry
    await registry.register_connection(
        session_id,
        ConnectionType.STEPS,
        {
            "connected_at": datetime.utcnow().isoformat(),
            "client": str(websocket.client),
        },
    )

    # WARM POOL GRACE PERIOD: Wait for control connection if this is a new session
    # This prevents the session from being cleaned up before Fargate runners can connect
    control_conn = await registry.get_connection_info(
        session_id, ConnectionType.CONTROL
    )

    logger.info(
        f"[STEPS_DEBUG] Initial control connection check for {session_id}: {control_conn is not None}"
    )

    # Also check if this session has a warm runner mapping
    redis = await _get_redis()
    mapping_key = f"session_mapping:{session_id}"
    warm_runner_id = await redis.get(mapping_key)
    if warm_runner_id:
        logger.info(
            f"[STEPS_DEBUG] Session {session_id} is mapped FROM warm runner: {warm_runner_id}"
        )
        # Check if the warm runner has a control connection
        warm_control_conn = await registry.get_connection_info(
            warm_runner_id, ConnectionType.CONTROL
        )
        if warm_control_conn:
            logger.info(
                f"[STEPS_DEBUG] Warm runner {warm_runner_id} has control connection, sending start_screencast"
            )
            try:
                await router.send_message(
                    warm_runner_id,
                    ConnectionType.CONTROL,
                    {"type": "start_screencast"},
                    MessagePriority.HIGH,
                )
                logger.info(
                    f"[STEPS_DEBUG] ✅ Sent start_screencast to warm runner {warm_runner_id}"
                )
            except Exception as e:
                logger.error(
                    f"[STEPS_DEBUG] ❌ Error sending start_screencast to warm runner: {e}"
                )

    if not control_conn:
        # Check if this is a warm pool session (recently started)
        redis = await _get_redis()
        session_meta = await redis.get(f"session:{session_id}")
        if session_meta:
            # Debug: Check all possible mappings
            # Check forward mapping (session -> warm)
            await redis.get(f"session_mapping:{session_id}")
            # Check reverse mapping (session <- warm)
            reverse_warms = await cast(
                Any, redis.smembers(f"session_mapping_reverse:{session_id}")
            )
            logger.info(
                f"[STEPS_DEBUG]   Reverse mappings: {session_id} <- {list(reverse_warms)}"
            )
            logger.info(
                f"[PERF_TIMING] session_id={session_id} step=backend_grace_period_start time={int(time.time() * 1000)} elapsed=0"
            )

            # Grace period configuration with enhanced retry logic
            WARM_POOL_GRACE_PERIOD = settings.WARM_POOL_GRACE_PERIOD
            CHECK_INTERVAL = settings.WARM_POOL_CHECK_INTERVAL

            retries = 0
            max_retries = int(WARM_POOL_GRACE_PERIOD / CHECK_INTERVAL)

            while retries < max_retries:
                retries += 1

                # Check if control connection has arrived
                control_conn = await registry.get_connection_info(
                    session_id, ConnectionType.CONTROL
                )

                if control_conn:
                    logger.info(
                        f"[STEPS WS] ✅ Control connection established after {retries} attempts "
                        f"({retries * CHECK_INTERVAL:.1f}s)"
                    )
                    logger.info(
                        f"[STEPS WS] Control connection details: process_id={control_conn.process_id}, "
                        f"state={control_conn.state}, metadata={control_conn.metadata}"
                    )

                    # Send control_ready signal to frontend
                    try:
                        await websocket.send_json(
                            {
                                "type": "control_ready",
                                "status": True,
                                "timestamp": time.time(),
                            }
                        )
                    except Exception as e:
                        logger.error(f"Error sending control_ready signal: {e}")

                    # IMMEDIATELY START SCREENCAST when control connection is found
                    try:
                        logger.info(
                            f"[STEPS WS] Sending start_screencast to session {session_id}"
                        )
                        msg_id = await router.send_message(
                            session_id,
                            ConnectionType.CONTROL,
                            {"type": "start_screencast"},
                            MessagePriority.HIGH,
                        )
                        logger.info(
                            f"[STEPS WS] start_screencast sent with message ID: {msg_id}"
                        )
                        logger.info(
                            f"[PERF_TIMING] session_id={session_id} step=backend_immediate_screencast_sent time={int(time.time() * 1000)} elapsed=0"
                        )
                        redis = await _get_redis()
                        await redis.setex(f"screencast:active:{session_id}", 300, "1")
                    except Exception as e:
                        logger.error(
                            f"[STEPS WS] Error sending immediate start_screencast: {e}"
                        )
                    break

                # Check reverse mapping if not found
                mapping_key = f"session_mapping_reverse:{session_id}"
                redis = await _get_redis()
                warm_sessions = await cast(Any, redis.smembers(mapping_key))
                if warm_sessions:
                    logger.info(
                        f"[STEPS WS] Found {len(warm_sessions)} warm pool mappings for {session_id}: {list(warm_sessions)}"
                    )
                else:
                    # Rate limit this debug log - only log once every 5 seconds per session
                    import time

                    current_time = time.time()
                    last_log = _last_log_times.get(session_id, 0)

                    if current_time - last_log > 5:  # Only log once every 5 seconds
                        logger.info(
                            f"[STEPS_DEBUG] No reverse mappings found for {session_id}"
                        )
                        _last_log_times[session_id] = current_time

                    # Also check router's in-memory mappings
                    router_mappings = getattr(router, "_session_mappings", {})
                    if current_time - last_log > 5:  # Same rate limit for this log
                        logger.info(
                            f"[STEPS_DEBUG] Router in-memory mappings: {router_mappings}"
                        )

                    # Check if any warm runner maps to this session
                    for warm_id, mapped_session in router_mappings.items():
                        if mapped_session == session_id:
                            logger.info(
                                f"[STEPS_DEBUG] Found in-memory mapping: {warm_id} -> {session_id}"
                            )
                    for warm_id in warm_sessions:
                        control_conn = await registry.get_connection_info(
                            warm_id, ConnectionType.CONTROL
                        )
                        if control_conn:
                            logger.info(
                                f"[STEPS WS] ✅ Found control via reverse mapping: {warm_id}"
                            )
                            # IMMEDIATELY START SCREENCAST when warm pool control is found
                            try:
                                await router.send_message(
                                    warm_id,
                                    ConnectionType.CONTROL,
                                    {"type": "start_screencast"},
                                    MessagePriority.HIGH,
                                )
                                logger.info(
                                    f"[PERF_TIMING] session_id={session_id} step=backend_immediate_screencast_sent_warm time={int(time.time() * 1000)} elapsed=0"
                                )
                                await redis.setex(
                                    f"screencast:active:{warm_id}", 300, "1"
                                )
                            except Exception as e:
                                logger.error(
                                    f"[STEPS WS] Error sending immediate start_screencast to warm pool: {e}"
                                )
                            break
                    if control_conn:
                        break

                # Check if the WebSocket is still connected
                if websocket.client_state != WebSocketState.CONNECTED:
                    return

                await asyncio.sleep(CHECK_INTERVAL)

            if not control_conn:
                logger.warning(
                    f"[STEPS WS] ⚠️ Grace period expired ({WARM_POOL_GRACE_PERIOD}s) "
                    f"without control connection for {session_id} after {retries} retries"
                )
                # Continue anyway - the session might use a proxy or be handled differently

    # Register message handler with router
    async def handle_incoming_message(payload: Dict[str, Any]) -> None:
        """Handle messages routed to this connection."""
        try:
            # Check WebSocket state before sending
            if websocket.client_state != WebSocketState.CONNECTED:
                logger.warning(
                    f"[STEPS WS] WebSocket not connected, state: {websocket.client_state}"
                )
                return

            # Debug log for ai_substep messages
            if "raw" in payload:
                try:
                    raw_data = json.loads(payload["raw"])
                    if raw_data.get("type") == "ai_substep":
                        logger.info(
                            f"[STEPS WS] Received ai_substep to forward to frontend - stepId: {raw_data.get('stepId')}, substep: {raw_data.get('substep', {}).get('type')}"
                        )
                except json.JSONDecodeError:
                    pass

            # Convert payload to text if it has a 'raw' field
            if "raw" in payload:
                await websocket.send_text(payload["raw"])
                # Log successful send for ai_substep
                try:
                    raw_data = json.loads(payload["raw"])
                    if raw_data.get("type") == "ai_substep":
                        logger.info(
                            "[STEPS WS] Successfully sent ai_substep to frontend WebSocket"
                        )
                except json.JSONDecodeError:
                    pass
            else:
                await websocket.send_text(json.dumps(payload))
        except WebSocketDisconnect:
            pass
        except Exception as e:
            logger.error(f"Error handling incoming message: {e}")

    await router.register_handler(
        session_id, ConnectionType.STEPS, handle_incoming_message
    )

    # Check for pending responses
    try:
        pending_pattern = f"pending_response:{session_id}:*"
        redis = await _get_redis()
        pending_keys = await redis.keys(pending_pattern)
        logger.info(
            f"[STEPS WS] Checking for pending responses with pattern: {pending_pattern}"
        )

        if pending_keys:
            for key in pending_keys:
                redis = await _get_redis()
                response = await redis.get(key)
                if response:
                    await websocket.send_text(response)
                    await redis.delete(key)
    except Exception as e:
        logger.error(f"Error checking pending responses: {e}")

    # Check if we're the first viewer
    step_connections = await registry.get_session_connections(session_id)
    step_fans_count = sum(
        1 for c in step_connections if c.connection_type == ConnectionType.STEPS
    )

    if step_fans_count == 1:  # We're the first
        logger.info(f"[STEPS WS] First viewer connected for session {session_id}")

        # CRITICAL: For warm pool reuse, we need to check if there's already a control connection
        # via a mapping that we might have missed during grace period
        control_conn = await registry.get_connection_info(
            session_id, ConnectionType.CONTROL
        )
        if control_conn:
            logger.info(
                f"[STEPS_DEBUG] Control connection NOW exists for {session_id}, sending start_screencast"
            )
            try:
                await router.send_message(
                    session_id,
                    ConnectionType.CONTROL,
                    {"type": "start_screencast"},
                    MessagePriority.HIGH,
                )
            except Exception as e:
                logger.error(f"Error sending start_screencast: {e}")

        # Check if screencast is already active (for warm pool runners)
        screencast_active = False

        # Check the actual session first
        redis = await _get_redis()
        if await redis.get(f"screencast:active:{session_id}"):
            screencast_active = True

        # Check warm pool mappings
        if not screencast_active:
            mapping_key = f"session_mapping_reverse:{session_id}"
            redis = await _get_redis()
            warm_sessions = await redis.smembers(mapping_key)  # type: ignore[misc]
            for warm_id in warm_sessions:
                if await redis.get(f"screencast:active:{warm_id}"):
                    screencast_active = True
                    logger.info(
                        f"[STEPS WS] Screencast already active via warm runner {warm_id}"
                    )
                    break

        # Only send start_screencast if not already active
        if not screencast_active:
            # Send start_screencast command
            control_conn = await registry.get_connection_info(
                session_id, ConnectionType.CONTROL
            )

            if control_conn:
                # Agent is connected, send via router
                await router.send_message(
                    session_id,
                    ConnectionType.CONTROL,
                    {"type": "start_screencast"},
                    MessagePriority.HIGH,
                )
            else:
                # Check if this is a proxy session
                try:
                    proxy_sent = await proxy_manager.forward_to_cli(
                        session_id,
                        {"type": "start_screencast", "sessionId": session_id},
                    )
                    if proxy_sent:
                        logger.info(
                            f"[STEPS WS] ✅ Sent start_screencast to CLI proxy for session {session_id}"
                        )
                except Exception as e:
                    logger.error(f"Error sending start_screencast to CLI proxy: {e}")
        else:
            logger.info(
                f"[STEPS WS] Screencast already active for session {session_id}"
            )

        # After sending start_screencast, request an initial DOM snapshot and frame
        control_conn = await registry.get_connection_info(
            session_id, ConnectionType.CONTROL
        )
        if control_conn:
            await router.send_message(
                session_id,
                ConnectionType.CONTROL,
                {
                    "type": "get_initial_state"
                },  # New message type to request initial frame and snapshot
                MessagePriority.HIGH,
            )

        # Provision files for the first viewer
        logger.info(
            f"[STEPS WS] First viewer connected, checking for files to provision for {session_id}"
        )
        if await proxy_manager.get_proxy_for_session(session_id):
            await _provision_files_to_runner(session_id, None)
        else:
            await _provision_files_to_runner(session_id, None)

    # Get queued messages if any
    queued_messages = await registry.get_queued_messages(
        session_id, ConnectionType.STEPS
    )
    for msg in queued_messages:
        try:
            await websocket.send_text(json.dumps(msg))
        except Exception as e:
            logger.error(f"Error sending queued message: {e}")

    # Main message loop
    try:
        while True:
            raw_msg = await websocket.receive_text()

            timestamp = datetime.now().strftime("%Y-%m-%d %H:%M:%S.%f")[:-3]
            logger.info(
                f"[STEPS WS] [{timestamp}] Received message from frontend: {raw_msg[:200]}..."
            )

            # Parse and validate message
            try:
                data = json.loads(raw_msg)
                msg_type = data.get("type") or data.get("event")

            except json.JSONDecodeError:
                data = None
                msg_type = None

            # Validate execute_step messages
            if data and data.get("type") == "execute_step" and "step" in data:
                try:
                    validate_step(data["step"])
                except StepValidationError as err:
                    # Bounce the error back to this viewer only
                    await websocket.send_text(
                        json.dumps(
                            {
                                "type": "step_validation_error",
                                "error": str(err),
                                "original_step": data["step"],
                            }
                        )
                    )
                    continue  # don't forward invalid step

            # Handle recording commands
            if data and msg_type in ["start_recording", "stop_recording"]:
                # Clear existing recording processor if starting new recording
                if msg_type == "start_recording":
                    processor = await get_recording_processor(session_id)
                    await processor.clear()
                    logger.info(
                        f"[STEPS WS] Cleared existing recording processor for session {session_id}"
                    )

                # Send acknowledgment back to frontend
                if msg_type == "start_recording":
                    await websocket.send_text(
                        json.dumps(
                            {
                                "type": "recording.started",
                                "data": {"session_id": session_id},
                            }
                        )
                    )
                elif msg_type == "stop_recording":
                    # Get confirmed steps if we have a processor
                    step_count = 0
                    # Note: Getting confirmed steps would require additional implementation

                    await websocket.send_text(
                        json.dumps(
                            {
                                "type": "recording.stopped",
                                "data": {
                                    "session_id": session_id,
                                    "step_count": step_count,
                                },
                            }
                        )
                    )

            # Forward message to control channel
            control_conn = await registry.get_connection_info(
                session_id, ConnectionType.CONTROL
            )

            # WARM POOL FIX: If no direct control connection, check for warm pool mapping
            warm_session_id = None
            if not control_conn:
                # Check reverse mapping to find warm runner
                reverse_key = f"session_mapping_reverse:{session_id}"
                redis = await _get_redis()
                warm_sessions = await redis.smembers(reverse_key)  # type: ignore[misc]
                for warm_id in warm_sessions:
                    if warm_id and warm_id.startswith("warm-"):
                        # Check if this warm runner has a control connection
                        warm_control = await registry.get_connection_info(
                            warm_id, ConnectionType.CONTROL
                        )
                        if warm_control:
                            logger.info(
                                f"[STEPS WS] Found control via warm pool mapping: {session_id} -> {warm_id}"
                            )
                            control_conn = warm_control
                            warm_session_id = warm_id
                            break

            if control_conn:
                # Agent is connected, send via router
                logger.info(
                    f"[STEPS WS] Control connection found for {session_id}, forwarding message"
                )
                # Forward the message as-is to the control channel
                # The runner-v2 expects the exact message format from the frontend
                target_id = warm_session_id if warm_session_id else session_id
                msg_id = await router.send_message(
                    target_id,
                    ConnectionType.CONTROL,
                    data,  # Send the original data without modification
                    MessagePriority.NORMAL,
                )
                logger.info(
                    f"[STEPS WS] Forwarded message to control channel via router (msg_id: {msg_id})"
                )
            else:
                proxy_sent = False  # Track if message was sent via any method

                # WARM POOL DEBUG: Check if this might be a mapped session
                mapping_key = f"session_mapping_reverse:{session_id}"
                redis = await _get_redis()
                warm_sessions = await cast(Any, redis.smembers(mapping_key))
                if warm_sessions:
                    logger.info(
                        f"[STEPS WS] Found warm pool mappings for {session_id}: {warm_sessions}"
                    )
                    for warm_session in warm_sessions:
                        warm_conn = await registry.get_connection_info(
                            warm_session, ConnectionType.CONTROL
                        )
                        if warm_conn:
                            logger.info(
                                f"[STEPS WS] ✅ Found control connection via warm session {warm_session}"
                            )
                            # Send the message - router will handle the mapping
                            msg_id = await router.send_message(
                                session_id,  # Use the NEW session ID - router will resolve it
                                ConnectionType.CONTROL,
                                json.loads(raw_msg)
                                if isinstance(raw_msg, str)
                                else raw_msg,
                                MessagePriority.NORMAL,
                            )
                            logger.info(
                                f"[STEPS WS] Forwarded message via warm pool mapping (msg_id: {msg_id})"
                            )
                            proxy_sent = (
                                True  # Skip proxy attempt since we sent via router
                            )
                            break

                # Check if there's a proxy connection
                if not proxy_sent:
                    try:
                        proxy_sent = await proxy_manager.forward_to_cli(
                            session_id, json.loads(raw_msg)
                        )
                        if proxy_sent:
                            logger.info(
                                f"[STEPS WS] ✅ Forwarded message to CLI proxy for session {session_id}"
                            )
                    except Exception as e:
                        logger.error(f"Error forwarding to CLI proxy: {e}")

                if not proxy_sent:
                    # Queue the message for later delivery
                    await registry.queue_message(
                        session_id,
                        ConnectionType.CONTROL,
                        json.loads(raw_msg) if isinstance(raw_msg, str) else raw_msg,
                    )

    except WebSocketDisconnect:
        logger.info(
            f"DEBUG_RUNNER: [STEPS_HANDLER_NORMAL_DISCONNECT] session_id={session_id}"
        )
    except Exception as e:
        logger.error(
            f"DEBUG_RUNNER: [STEPS_HANDLER_ERROR] session_id={session_id} error={str(e)}"
        )
        logger.error(
            "WebSocket error",
            category=LogCategory.WORKER,
            error=str(e),
            session_id=session_id,
        )

    # Cleanup
    finally:
        logger.info(
            f"DEBUG_RUNNER: [STEPS_HANDLER_CLEANUP_START] session_id={session_id}"
        )

        # Unregister from registry
        await registry.unregister_connection(session_id, ConnectionType.STEPS)
        await router.unregister_handler(
            session_id, ConnectionType.STEPS, handle_incoming_message
        )
        logger.info(
            f"DEBUG_RUNNER: [STEPS_HANDLER_UNREGISTERED] session_id={session_id}"
        )

        # Clean up session mappings
        from backend.app.features.worker.service import _cleanup_mappings

        redis = await _get_redis()
        await _cleanup_mappings(session_id, redis)
        logger.info(
            f"DEBUG_RUNNER: [STEPS_SESSION_MAPPINGS_CLEANED] session_id={session_id}"
        )

        # Clean up rate limiting tracker
        if session_id in _last_log_times:
            del _last_log_times[session_id]

        # Check if we're the last viewer
        step_connections = await registry.get_session_connections(session_id)
        step_fans_count = sum(
            1 for c in step_connections if c.connection_type == ConnectionType.STEPS
        )

        if step_fans_count == 0:  # We were the last
            # Send stop_screencast command
            control_conn = await registry.get_connection_info(
                session_id, ConnectionType.CONTROL
            )

            if control_conn:
                # Agent is connected, send via router
                await router.send_message(
                    session_id,
                    ConnectionType.CONTROL,
                    {"type": "stop_screencast"},
                    MessagePriority.HIGH,
                )
            else:
                # Try proxy
                try:
                    proxy_sent = await proxy_manager.forward_to_cli(
                        session_id, {"type": "stop_screencast", "sessionId": session_id}
                    )
                    if proxy_sent:
                        logger.info(
                            f"[STEPS WS] Sent stop_screencast to CLI proxy for session {session_id}"
                        )
                except Exception as e:
                    logger.error(f"Error sending stop_screencast to CLI proxy: {e}")

        logger.info(
            f"DEBUG_RUNNER: [STEPS_HANDLER_CLEANUP_COMPLETE] session_id={session_id}"
        )


# Re-export for backwards compatibility
__all__ = ["handle_control_websocket", "handle_steps_websocket"]
