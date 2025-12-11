import asyncio
import json
import logging
import time
from contextlib import asynccontextmanager
from typing import Any, AsyncIterator, Dict, List, Optional

import aiohttp

from backend.app.core.config import settings
from backend.app.features.worker.service import _lease_idle, _release_to_idle

logger = logging.getLogger("ecs_launcher_v2")


@asynccontextmanager
async def launch(
    run_id: str,
    cmds: List[Dict[str, Any]],
    env: Optional[Dict[str, str]] = None,
    files_dir: Optional[str] = None,
    base_url: Optional[str] = None,
) -> AsyncIterator[AsyncIterator[Dict[str, Any]]]:
    """Launch using a warm pool runner via WebSocket CONTROL channel for Runner v2."""

    logger.info("Run %s: ECS launcher v2 - leasing runner from warm pool", run_id)
    logger.info("Run %s: Commands to execute: %d", run_id, len(cmds))
    logger.debug(
        "Run %s: Command details: %s",
        run_id,
        json.dumps([{"id": c.get("id"), "verb": c.get("verb")} for c in cmds]),
    )

    # Lease a runner from the warm pool
    logger.info("Run %s: 🏊 Attempting to lease runner from warm pool", run_id)
    meta = await _lease_idle()
    if not meta:
        logger.warning(
            "Run %s: No runners available in warm pool, creating on-demand runner",
            run_id,
        )

        # Fallback: Create a runner on-demand
        try:
            import uuid

            from backend.app.container_manager import start_runner

            session_id = f"ondemand-{uuid.uuid4()}"
            logger.info("Run %s: Starting on-demand runner %s", run_id, session_id)

            # Start a new runner with headless mode
            meta = await start_runner(session_id, headless_mode=True)

            # Wait a bit for the runner to be ready
            await asyncio.sleep(3)

            logger.info(
                "Run %s: On-demand runner %s started successfully", run_id, session_id
            )

            # Note: This runner will not be returned to the pool, it will be terminated after use

        except Exception as e:
            logger.error(
                "Run %s: Failed to create on-demand runner: %s", run_id, str(e)
            )
            raise RuntimeError(
                f"No runners available in warm pool and failed to create on-demand runner: {str(e)}"
            ) from e

    try:
        # TypedDict uses dictionary indexing, not .get()
        session_id = meta["sessionId"]
        logger.info("Run %s: Leased warm runner %s", run_id, session_id)
        logger.info("Run %s: Runner metadata: %s", run_id, json.dumps(meta))
    except (KeyError, TypeError) as e:
        logger.error(f"Run {run_id}: Failed to get sessionId from runner metadata: {e}")
        logger.debug(f"Metadata type: {type(meta)}, content: {meta}")
        raise RuntimeError("Invalid runner metadata: missing sessionId") from e

    # CRITICAL: Register session mapping so commands can be routed correctly
    # This ensures that when the worker sends commands, they go to the right runner
    from backend.app.redis_client import get_redis as _get_redis

    redis_client = await _get_redis()

    # Create a mapping from run_id to warm runner session
    # This helps with debugging and tracking
    mapping_key = f"run_session_mapping:{run_id}"
    await redis_client.set(mapping_key, session_id, ex=3600)  # 1 hour expiry
    logger.info(
        "Run %s: Created run->session mapping: %s -> %s", run_id, run_id, session_id
    )

    # Also store reverse mapping for debugging
    reverse_key = f"session_mapping_reverse:{session_id}"
    await redis_client.sadd(reverse_key, run_id)
    await redis_client.expire(reverse_key, 3600)  # 1 hour expiry

    # CRITICAL: Register the session mapping with the WebSocket router
    # This ensures messages sent to run_id are routed to the warm pool session
    if session_id.startswith("warm-"):
        logger.info(
            "Run %s: 🔄 WARM POOL DETECTED - Registering WebSocket router mapping: %s -> %s",
            run_id,
            session_id,
            run_id,
        )
        from backend.app.features.worker.ws_router import router

        await router.register_session_mapping(session_id, run_id)
        logger.info("Run %s: ✅ Router mapping registered", run_id)

        # Also register in the registry for consistency
        from backend.app.features.worker.ws_registry import registry

        await registry.register_session_mapping(session_id, run_id)
        logger.info("Run %s: ✅ Registry mapping registered", run_id)

    # Build WebSocket URL for control channel
    api_host = settings.API_PUBLIC_HOST
    if not api_host:
        api_host = "api.withkeystone.com"  # Fallback for misconfigured environments

    # Use appropriate protocol based on host
    if "localhost" in api_host or "127.0.0.1" in api_host:
        protocol = "ws"  # Use ws:// for local development
    else:
        protocol = "wss"  # Use wss:// for production

    # Connect to the control WebSocket endpoint (no auth needed)
    control_ws_url = f"{protocol}://{api_host}/api/v1/ws/control/{session_id}"

    logger.info("Run %s: 🌐 Connecting to runner v2 via WebSocket", run_id)
    logger.info("  Control channel: %s", control_ws_url)
    logger.info(
        "  Session type: %s",
        "warm pool" if session_id.startswith("warm-") else "on-demand",
    )

    control_session = aiohttp.ClientSession()
    control_ws = None

    try:
        # Connect to control channel
        headers = {
            "X-Runner-API-Key": settings.RUNNER_API_KEY,
            "User-Agent": "Keystone-Backend-Client",
        }

        control_ws = await control_session.ws_connect(control_ws_url, headers=headers)
        logger.info(
            "Run %s: ✅ WebSocket control channel connected to runner v2", run_id
        )
        logger.info(
            "Run %s: WebSocket state: %s", run_id, control_ws._response.connection
        )

        # CRITICAL: For warm pool runners, send SESSION_ID command to switch context
        if session_id.startswith("warm-"):
            logger.info(
                "Run %s: Sending SESSION_ID command to switch warm runner %s -> %s",
                run_id,
                session_id,
                run_id,
            )
            session_switch_cmd = {
                "type": "SESSION_ID",
                "id": f"session-switch-{run_id}",
                "sessionId": run_id,
            }
            await control_ws.send_json(session_switch_cmd)
            logger.info("Run %s: 📤 SESSION_ID command sent to switch context", run_id)
            logger.debug(
                "Run %s: SESSION_ID command details: %s",
                run_id,
                json.dumps(session_switch_cmd),
            )

            # Wait longer for the session switch to complete
            # This gives the runner time to update its context
            await asyncio.sleep(2.0)
            logger.info(
                "Run %s: ⏱️ Waited 2s for SESSION_ID switch to complete", run_id
            )

        # Send environment setup via execute command
        if env or base_url:
            # Runner v2 receives environment through the launch, but we can send updates
            logger.info(
                "Run %s: Environment will be passed through execute commands", run_id
            )

        # Send all commands via CONTROL channel
        logger.info(
            "Run %s: 📨 Starting to send %d commands via CONTROL channel",
            run_id,
            len(cmds),
        )

        # After SESSION_ID switch, we need to send to the NEW session ID via router
        # The runner is now listening on run_id, not the warm session ID
        if session_id.startswith("warm-"):
            logger.info(
                "Run %s: 🔄 Using router to send commands (warm pool runner switched to %s)",
                run_id,
                run_id,
            )
            from backend.app.features.worker.types import ConnectionType

            for i, cmd in enumerate(cmds):
                # Commands should already be in CommandPayload format from run_executor_v2
                execute_msg = {"type": "execute", "payload": cmd}

                # Send via router to the NEW session ID (run_id)
                await router.send_message(
                    run_id,  # Send to the NEW session ID that the runner switched to
                    ConnectionType.CONTROL,
                    execute_msg,
                )
                logger.info(
                    "Run %s: 📤 Sent command %d/%d: %s (id: %s) via router to %s",
                    run_id,
                    i + 1,
                    len(cmds),
                    cmd.get("verb", "unknown"),
                    cmd.get("id", "unknown"),
                    run_id,
                )
                # Log the raw message for debugging
                logger.debug(
                    "Run %s: Raw execute message sent via router: %s",
                    run_id,
                    json.dumps(execute_msg)[:500],  # Truncate for readability
                )
        else:
            # For on-demand runners, send directly via WebSocket
            for i, cmd in enumerate(cmds):
                # Commands should already be in CommandPayload format from run_executor_v2
                execute_msg = {"type": "execute", "payload": cmd}
                await control_ws.send_json(execute_msg)
                logger.info(
                    "Run %s: 📤 Sent command %d/%d: %s (id: %s) directly via WebSocket",
                    run_id,
                    i + 1,
                    len(cmds),
                    cmd.get("verb", "unknown"),
                    cmd.get("id", "unknown"),
                )
                # Log the raw message for debugging
                logger.debug(
                    "Run %s: Raw execute message sent: %s",
                    run_id,
                    json.dumps(execute_msg)[:500],  # Truncate for readability
                )

        logger.info(
            "Run %s: ✅ All %d commands sent to CONTROL channel successfully",
            run_id,
            len(cmds),
        )

        async def _iter_stream() -> AsyncIterator[Dict[str, Any]]:
            """Read events from control WebSocket channel."""
            event_count = 0
            done_with_commands = False
            last_message_time = time.time()
            READ_TIMEOUT = 60  # 60 seconds without any message
            expected_responses = len(cmds)
            received_responses = 0
            logger.info(
                "Run %s: 👀 Waiting for %d command responses", run_id, expected_responses
            )

            try:
                while True:
                    try:
                        # Use wait_for with a 5-second timeout to check periodically
                        msg = await asyncio.wait_for(control_ws.receive(), timeout=5.0)
                        last_message_time = time.time()

                        if msg.type == aiohttp.WSMsgType.TEXT:
                            try:
                                event = json.loads(msg.data)
                                event_count += 1
                                event_type = event.get("event") or event.get("type")
                                logger.info(
                                    "Run %s: 📥 Control event received: %s (event #%d)",
                                    run_id,
                                    event_type,
                                    event_count,
                                )
                                logger.debug(
                                    "Run %s: Raw event data: %s",
                                    run_id,
                                    msg.data[:200] if len(msg.data) > 200 else msg.data,
                                )

                                # Handle execute responses (RunResult)
                                if "status" in event and "verb" in event:
                                    received_responses += 1
                                    logger.info(
                                        "Run %s: 🎯 Command response %d/%d: verb=%s, status=%s, id=%s",
                                        run_id,
                                        received_responses,
                                        expected_responses,
                                        event.get("verb"),
                                        event.get("status"),
                                        event.get("id"),
                                    )
                                    # This is a RunResult - convert to v1 format
                                    v1_event = {
                                        "event": "command_status",
                                        "actionId": event.get("id", ""),
                                        "cmd": {
                                            "type": event.get("verb", ""),
                                            "id": event.get("id", ""),
                                        },
                                        "verb": event.get("verb", ""),
                                        "status": event.get("status", ""),
                                        "error": event.get("error"),
                                        "errorDetails": event.get("errorDetails"),
                                        "store": event.get("store"),
                                    }
                                    yield v1_event

                                    # Check if this was the last command
                                    if event.get("id", "").startswith(
                                        f"{run_id}_step_"
                                    ) and event.get("status") in ["passed", "error"]:
                                        # Check if this event ID exactly matches the last command's ID
                                        last_cmd = cmds[-1] if cmds else None
                                        if last_cmd and event.get("id") == last_cmd.get(
                                            "id"
                                        ):
                                            done_with_commands = True
                                            logger.info(
                                                "Run %s: Last command completed", run_id
                                            )
                                            break

                                # Log events are important for debugging
                                elif event_type == "log":
                                    logger.info(
                                        "Run %s: 📝 [RUNNER-%s] %s",
                                        run_id,
                                        event.get("level", "info").upper(),
                                        event.get("message", ""),
                                    )
                                elif event_type == "heartbeat":
                                    logger.debug(
                                        "Run %s: 💓 Heartbeat received from runner",
                                        run_id,
                                    )
                                elif event_type == "heartbeat_response":
                                    logger.debug(
                                        "Run %s: 💓 Heartbeat response from runner",
                                        run_id,
                                    )

                                # Pass through all events
                                yield event

                            except json.JSONDecodeError:
                                logger.warning(
                                    "Run %s: Failed to parse control message: %s",
                                    run_id,
                                    msg.data[:100],
                                )
                        elif msg.type == aiohttp.WSMsgType.ERROR:
                            logger.error(
                                "Run %s: Control WebSocket error: %s",
                                run_id,
                                control_ws.exception(),
                            )
                            break
                        elif msg.type == aiohttp.WSMsgType.CLOSED:
                            logger.info("Run %s: Control WebSocket closed", run_id)
                            break

                        if done_with_commands:
                            break
                    except asyncio.TimeoutError:
                        # Check if we've been idle too long
                        time_since_last = time.time() - last_message_time
                        if time_since_last > READ_TIMEOUT:
                            logger.error(
                                "Run %s: ❌ TIMEOUT - No messages for %ds (received %d/%d responses)",
                                run_id,
                                READ_TIMEOUT,
                                received_responses,
                                expected_responses,
                            )
                            logger.error(
                                "Run %s: Debug info - event_count=%d, last_message_age=%ds",
                                run_id,
                                event_count,
                                int(time_since_last),
                            )
                            yield {
                                "event": "timeout_error",
                                "error": "Runner not responding",
                                "lastMessageAge": time.time() - last_message_time,
                            }
                            break
                        # Otherwise continue waiting
                        if event_count == 0:
                            logger.warning(
                                "Run %s: ⚠️ No events received yet after %ds",
                                run_id,
                                int(time.time() - last_message_time),
                            )
                        continue

            except Exception as e:
                logger.error(
                    "Run %s: ❌ Error reading from control channel: %s", run_id, e
                )
                logger.error(
                    "Run %s: Error occurred after receiving %d/%d responses",
                    run_id,
                    received_responses,
                    expected_responses,
                )
                raise

            # Send dumpSteps to get timeline
            if control_ws and not control_ws.closed:
                try:
                    await control_ws.send_json({"type": "dumpSteps"})

                    # Wait for response
                    async for msg in control_ws:
                        if msg.type == aiohttp.WSMsgType.TEXT:
                            dump_event: Dict[str, Any] = json.loads(msg.data)
                            if dump_event.get("event") == "dumpSteps":
                                yield dump_event
                                break
                except Exception as e:
                    logger.warning("Run %s: Failed to get timeline: %s", run_id, e)

            logger.info(
                "Run %s: 🏁 Event stream ended after %d events (received %d/%d command responses)",
                run_id,
                event_count,
                received_responses,
                expected_responses,
            )

        yield _iter_stream()

    except Exception as e:
        logger.error("Run %s: ❌ Fatal error in ECS launcher v2: %s", run_id, e)
        logger.error("Run %s: Error type: %s", run_id, type(e).__name__)
        import traceback

        logger.error("Run %s: Traceback: %s", run_id, traceback.format_exc())
        raise
    finally:
        # Clean up
        if control_ws and not control_ws.closed:
            await control_ws.close()
        await control_session.close()

        # Handle runner cleanup based on type
        if session_id and session_id.startswith("ondemand-"):
            # On-demand runners should be terminated, not returned to pool
            try:
                from backend.app.container_manager import stop_runner

                await stop_runner(meta)
                logger.info(
                    "Run %s: Terminated on-demand runner %s", run_id, session_id
                )
            except Exception as e:
                logger.error("Run %s: Failed to stop on-demand runner: %s", run_id, e)
        else:
            # Send WARM_POOL_RESET command before releasing warm pool runners
            try:
                logger.info(
                    "Run %s: Sending WARM_POOL_RESET to runner %s before pool release",
                    run_id,
                    session_id,
                )

                # Connect to control channel to send reset command
                reset_session = aiohttp.ClientSession()
                reset_ws = None
                try:
                    headers = {
                        "X-Runner-API-Key": settings.RUNNER_API_KEY,
                        "User-Agent": "Keystone-Backend-Client",
                    }
                    reset_ws = await reset_session.ws_connect(
                        control_ws_url, headers=headers
                    )

                    reset_cmd = {
                        "type": "execute",
                        "payload": {
                            "verb": "WARM_POOL_RESET",
                            "id": f"reset-{run_id}-{int(time.time())}",
                            "args": {},
                        },
                    }
                    await reset_ws.send_json(reset_cmd)

                    # Wait for acknowledgment or timeout
                    try:

                        async def wait_for_ack() -> None:
                            async for msg in reset_ws:
                                if msg.type == aiohttp.WSMsgType.TEXT:
                                    event = json.loads(msg.data)
                                    payload = reset_cmd.get("payload", {})
                                    if isinstance(payload, dict) and event.get(
                                        "id"
                                    ) == payload.get("id"):
                                        logger.info(
                                            "Run %s: ✅ WARM_POOL_RESET completed with status: %s",
                                            run_id,
                                            event.get("status"),
                                        )
                                        return

                        await asyncio.wait_for(wait_for_ack(), timeout=2.0)
                    except asyncio.TimeoutError:
                        logger.warning(
                            "Run %s: WARM_POOL_RESET acknowledgment timeout, continuing anyway",
                            run_id,
                        )
                finally:
                    if reset_ws and not reset_ws.closed:
                        await reset_ws.close()
                    await reset_session.close()
            except Exception as e:
                logger.error("Run %s: Failed to send WARM_POOL_RESET: %s", run_id, e)
                # Continue with release even if reset fails

            # Release warm pool runners back to the pool
            try:
                await _release_to_idle(meta)
                logger.info(
                    "Run %s: Released runner %s back to warm pool", run_id, session_id
                )
            except Exception as e:
                logger.error("Run %s: Failed to release runner to pool: %s", run_id, e)
