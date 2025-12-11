"""ECS launcher v2 for Celery tasks.

This launcher uses the pool_service for warm pool management.
"""
import asyncio
import json
import logging
from contextlib import asynccontextmanager
from typing import Any, AsyncIterator, Dict, List, Optional

import aiohttp

from backend.app.core.config import settings
from backend.app.features.worker import pool_service

logger = logging.getLogger("ecs_launcher_sync_v2")


@asynccontextmanager
async def launch(
    run_id: str,
    cmds: List[Dict[str, Any]],
    env: Optional[Dict[str, str]] = None,
    files_dir: Optional[str] = None,
    base_url: Optional[str] = None,
) -> AsyncIterator[AsyncIterator[Dict[str, Any]]]:
    """Launch using a warm pool runner via WebSocket CONTROL channel for Runner v2.

    This version uses pool_service for warm pool management.
    """
    logger.info("Run %s: ECS launcher v2 - leasing runner from warm pool", run_id)

    # Lease a runner from the warm pool
    meta = await pool_service.lease()
    if not meta:
        logger.error("Run %s: No runners available in warm pool", run_id)
        raise RuntimeError("No runners available in warm pool")

    warm_runner_id = meta.get("sessionId")
    logger.info("Run %s: Leased warm runner %s", run_id, warm_runner_id)
    logger.info("Run %s: Warm runner metadata: %s", run_id, json.dumps(meta))

    # CRITICAL: Register session mapping so messages to run_id are routed to warm runner
    try:
        from backend.app.features.worker.ws_router import router

        await router.register_session_mapping(warm_runner_id, run_id)
        logger.info(
            "Run %s: Registered session mapping: %s -> %s",
            run_id,
            warm_runner_id,
            run_id,
        )

        # Debug: Check if mapping was actually created
        from backend.app.features.worker.ws_registry import registry

        mapped_id = await registry.get_session_mapping(run_id)
        logger.info(
            "Run %s: Verified session mapping: %s maps to %s", run_id, run_id, mapped_id
        )

        # Also create reverse mapping for frame routing (needed for steps handler)
        import redis.asyncio as aioredis

        redis_client = await aioredis.from_url(settings.REDIS_URL)  # type: ignore[no-untyped-call]
        try:
            reverse_key = f"session_mapping_reverse:{run_id}"
            await redis_client.sadd(reverse_key, warm_runner_id)
            await redis_client.expire(reverse_key, 3600)  # 1 hour TTL
            logger.info("Run %s: Created reverse mapping for frame routing", run_id)

            # Debug: Verify reverse mapping
            members = await redis_client.smembers(reverse_key)
            logger.info(
                "Run %s: Verified reverse mapping: %s has members %s",
                run_id,
                reverse_key,
                [m.decode() if isinstance(m, bytes) else m for m in members],
            )
        finally:
            await redis_client.close()
    except Exception as e:
        logger.error("Run %s: Failed to create session mapping: %s", run_id, e)
        # Continue anyway - some messages might still work

    # Build WebSocket URL for control channel
    api_host = settings.API_PUBLIC_HOST
    if not api_host or "localhost" in api_host:
        api_host = "api.withkeystone.com"  # Fallback for misconfigured environments

    # CRITICAL: Connect using the run_id, NOT the warm runner's session ID
    # The warm runner is mapped to run_id via router.register_session_mapping()
    control_ws_url = f"wss://{api_host}/api/v1/ws/control/{run_id}"

    logger.info("Run %s: Connecting to runner v2 via WebSocket", run_id)
    logger.info("  Control channel: %s", control_ws_url)

    control_session = aiohttp.ClientSession()
    control_ws = None

    try:
        # Connect to control channel
        control_ws = await control_session.ws_connect(control_ws_url)
        logger.info("Run %s: WebSocket control channel connected to runner v2", run_id)
        logger.info(
            "Run %s: Connected to %s (mapped from warm runner %s)",
            run_id,
            control_ws_url,
            warm_runner_id,
        )

        # CRITICAL: Check if the warm runner is actually connected
        # Send a ping or check runner status
        logger.info(
            "Run %s: Checking if warm runner %s is actually connected...",
            run_id,
            warm_runner_id,
        )

        # Check registry to see if warm runner is connected
        try:
            from backend.app.features.worker.ws_registry import registry

            connections = await registry.get_connections(warm_runner_id)
            logger.info(
                "Run %s: Registry connections for warm runner %s: %s",
                run_id,
                warm_runner_id,
                connections,
            )

            # Check if there's a control connection
            has_control = any(c["type"] == "control" for c in connections)
            logger.info(
                "Run %s: Warm runner %s has control connection: %s",
                run_id,
                warm_runner_id,
                has_control,
            )
        except Exception as e:
            logger.error(
                "Run %s: Failed to check registry for warm runner %s: %s",
                run_id,
                warm_runner_id,
                e,
            )

        # Give the runner a moment to fully establish the connection
        await asyncio.sleep(0.5)
        logger.info(
            "Run %s: Runner should be ready (warm runner %s)", run_id, warm_runner_id
        )

        # Send environment setup via execute command
        if env or base_url:
            # Runner v2 receives environment through the launch, but we can send updates
            logger.info(
                "Run %s: Environment will be passed through execute commands", run_id
            )

        # Send all commands via CONTROL channel
        for i, cmd in enumerate(cmds):
            # Commands should already be in CommandPayload format from run_executor_v2
            execute_msg = {"type": "execute", "payload": cmd}

            # Log the exact structure being sent
            logger.info(
                "Run %s: Sending command %d/%d: %s (id: %s)",
                run_id,
                i + 1,
                len(cmds),
                cmd.get("verb", "unknown"),
                cmd.get("id", "unknown"),
            )
            logger.info(
                "Run %s: Command structure - keys: %s",
                run_id,
                list(cmd.keys()) if isinstance(cmd, dict) else "Not a dict",
            )
            logger.info(
                "Run %s: Full execute message: %s", run_id, json.dumps(execute_msg)
            )

            await control_ws.send_json(execute_msg)

            # Log that we sent it
            logger.info(
                "Run %s: Command %d sent via WebSocket (warm runner: %s)",
                run_id,
                i + 1,
                warm_runner_id,
            )

            # Add a small delay between commands to avoid overwhelming the runner
            if i < len(cmds) - 1:
                await asyncio.sleep(0.05)

        logger.info(
            "Run %s: All %d commands sent to CONTROL channel", run_id, len(cmds)
        )

        # Log a summary of what was sent
        cmd_summary = []
        for cmd in cmds:
            cmd_summary.append(
                {
                    "id": cmd.get("id"),
                    "verb": cmd.get("verb"),
                    "has_args": bool(cmd.get("args")),
                }
            )
        logger.info("Run %s: Command summary: %s", run_id, json.dumps(cmd_summary))

        async def _iter_stream() -> AsyncIterator[Dict[str, Any]]:
            """Read events from control WebSocket channel."""
            event_count = 0
            done_with_commands = False
            last_event_time = asyncio.get_event_loop().time()
            timeout_seconds = 120  # 2 minutes timeout for any response

            logger.info(
                "Run %s: Starting event stream reader. Expecting responses for %d commands",
                run_id,
                len(cmds),
            )

            try:
                while True:
                    try:
                        # Wait for message with timeout
                        msg = await asyncio.wait_for(
                            control_ws.receive(),
                            timeout=5.0,  # 5 second timeout per message
                        )
                        last_event_time = asyncio.get_event_loop().time()

                        if msg.type == aiohttp.WSMsgType.TEXT:
                            try:
                                event = json.loads(msg.data)
                                event_count += 1
                                event_type = event.get("event") or event.get("type")
                                logger.info(
                                    "Run %s: Control event #%d: %s",
                                    run_id,
                                    event_count,
                                    event_type,
                                )

                                # Log the full event for debugging
                                logger.info(
                                    "Run %s: Full event data: %s",
                                    run_id,
                                    json.dumps(event)[:500],  # First 500 chars
                                )

                                # Handle execute responses (RunResult)
                                # The runner sends responses with event='command_status'
                                if event.get("event") == "command_status":
                                    logger.info(
                                        "Run %s: Got command_status event! ID: %s, Status: %s",
                                        run_id,
                                        event.get("id") or event.get("actionId"),
                                        event.get("status"),
                                    )

                                    # Extract verb from cmd object if not at top level
                                    verb = event.get("verb") or (
                                        event.get("cmd", {}).get("verb")
                                        if isinstance(event.get("cmd"), dict)
                                        else ""
                                    )

                                    # This is a RunResult - convert to v1 format
                                    v1_event = {
                                        "event": "command_status",
                                        "actionId": event.get("actionId")
                                        or event.get("id", ""),
                                        "cmd": event.get("cmd")
                                        or {
                                            "type": verb,
                                            "id": event.get("id", ""),
                                        },
                                        "verb": verb,
                                        "status": event.get("status", ""),
                                        "error": event.get("error"),
                                        "errorDetails": event.get("errorDetails"),
                                        "store": event.get("store"),
                                    }
                                    yield v1_event

                                    # Check if this was the last command
                                    cmd_id = event.get("id") or event.get(
                                        "actionId", ""
                                    )
                                    logger.debug(
                                        "Run %s: Command response - id=%s, status=%s, verb=%s",
                                        run_id,
                                        cmd_id,
                                        event.get("status"),
                                        verb,
                                    )

                                    if cmd_id.startswith(
                                        f"{run_id}_step_"
                                    ) and event.get("status") in [
                                        "passed",
                                        "error",
                                        "failed",
                                    ]:
                                        # Check if this event ID exactly matches the last command's ID
                                        last_cmd = cmds[-1] if cmds else None
                                        if last_cmd and cmd_id == last_cmd.get("id"):
                                            done_with_commands = True
                                            logger.info(
                                                "Run %s: Last command completed", run_id
                                            )
                                            break

                                # Log events are important for debugging
                                elif event_type == "log":
                                    logger.info(
                                        "Run %s: [%s] %s",
                                        run_id,
                                        event.get("level", "info"),
                                        event.get("message", ""),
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
                        # Check if we've been waiting too long
                        elapsed = asyncio.get_event_loop().time() - last_event_time
                        logger.debug(
                            "Run %s: No message received for %.1f seconds (timeout at %d)",
                            run_id,
                            elapsed,
                            timeout_seconds,
                        )

                        if elapsed > timeout_seconds:
                            logger.error(
                                "Run %s: Timeout waiting for runner response after %d seconds. Events received: %d",
                                run_id,
                                int(elapsed),
                                event_count,
                            )

                            # Log final diagnostic info
                            logger.error(
                                "Run %s: Commands sent: %d, Events received: %d, Last event time: %.1fs ago",
                                run_id,
                                len(cmds),
                                event_count,
                                elapsed,
                            )
                            break
                        # Otherwise continue waiting
                        continue

            except Exception as e:
                logger.error(
                    "Run %s: Error reading from control channel: %s", run_id, e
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
                "Run %s: Event stream ended after %d events", run_id, event_count
            )

        yield _iter_stream()

    except Exception as e:
        logger.error("Run %s: Error in ECS launcher v2: %s", run_id, e)
        raise
    finally:
        # Clean up
        if control_ws and not control_ws.closed:
            await control_ws.close()
        await control_session.close()

        # Release the runner back to the pool
        try:
            await pool_service.release_by_warm_id(warm_runner_id)
            logger.info(
                "Run %s: Released warm runner %s back to warm pool",
                run_id,
                warm_runner_id,
            )
        except Exception as e:
            logger.error(
                "Run %s: Failed to release warm runner %s to pool: %s",
                run_id,
                warm_runner_id,
                e,
            )
