import asyncio
import json
import logging
from contextlib import asynccontextmanager
from typing import Any, AsyncIterator, Dict, List, Optional

import aiohttp

from backend.app.core.config import settings
from backend.app.features.worker.service import _lease_idle, _release_to_idle

logger = logging.getLogger("ecs_launcher")


@asynccontextmanager
async def launch(
    run_id: str,
    cmds: List[Dict[str, Any]],
    env: Optional[Dict[str, str]] = None,
    files_dir: Optional[str] = None,
    base_url: Optional[str] = None,
) -> AsyncIterator[AsyncIterator[Dict[str, Any]]]:
    """Launch using a warm pool runner via WebSocket for ECS environments."""

    logger.info("Run %s: ECS launcher - leasing runner from warm pool", run_id)

    # Lease a runner from the warm pool
    meta = await _lease_idle()
    if not meta:
        logger.error("Run %s: No runners available in warm pool", run_id)
        raise RuntimeError("No runners available in warm pool")

    session_id = meta.get("sessionId")
    logger.info("Run %s: Leased warm runner %s", run_id, session_id)

    # Build WebSocket URL
    api_host = settings.API_PUBLIC_HOST
    if not api_host or "localhost" in api_host:
        api_host = "api.withkeystone.com"  # Fallback for misconfigured environments

    steps_ws_url = f"wss://{api_host}/api/v1/ws/steps/{session_id}"
    logger.info("Run %s: Connecting to runner via WebSocket: %s", run_id, steps_ws_url)

    ws_session = aiohttp.ClientSession()
    ws = None

    try:
        # Connect to the runner via WebSocket
        ws = await ws_session.ws_connect(steps_ws_url)
        logger.info("Run %s: WebSocket connected to runner", run_id)

        # IMPORTANT: Tell the runner to use the actual run_id for this execution
        session_setup = {
            "type": "SESSION_ID",
            "sessionId": run_id,  # Use the actual run ID, not the warm pool ID
        }
        await ws.send_json(session_setup)
        logger.info("Run %s: Sent session ID setup to use run_id for artifacts", run_id)

        # Send environment variables and base URL
        if env or base_url:
            # Ensure BASE_URL is in the env dict if base_url is provided
            env_dict = env or {}
            if base_url:
                env_dict["BASE_URL"] = base_url
                env_dict["START_URL"] = base_url
                logger.info(
                    "Run %s: Adding BASE_URL and START_URL to env: %s", run_id, base_url
                )

            env_msg = {"type": "ENV_SETUP", "env": env_dict, "baseUrl": base_url}
            await ws.send_json(env_msg)
            logger.info(
                "Run %s: Sent environment setup with %d variables",
                run_id,
                len(env_dict),
            )

        # Send all commands
        for i, cmd in enumerate(cmds):
            await ws.send_json(cmd)
            logger.info(
                "Run %s: Sent command %d/%d: %s",
                run_id,
                i + 1,
                len(cmds),
                cmd.get("type", "unknown"),
            )

        logger.info("Run %s: All %d commands sent", run_id, len(cmds))

        async def _iter_stream() -> AsyncIterator[Dict[str, Any]]:
            """Read events from WebSocket."""
            event_count = 0

            try:
                async for msg in ws:
                    if msg.type == aiohttp.WSMsgType.TEXT:
                        try:
                            event = json.loads(msg.data)
                            event_count += 1
                            event_type = event.get("event", "unknown")
                            logger.info(
                                "Run %s: Received event %d: type=%s, actionId=%s",
                                run_id,
                                event_count,
                                event_type,
                                event.get("actionId", "none"),
                            )
                            yield event

                            # Check for session end
                            if event.get("event") == "command_status" and event.get(
                                "actionId", ""
                            ).startswith("session-end-"):
                                logger.info(
                                    "Run %s: Session end received, waiting 2s for artifacts",
                                    run_id,
                                )
                                # Give the runner a moment to process SESSION_END and upload artifacts
                                await asyncio.sleep(2.0)
                                logger.info(
                                    "Run %s: Breaking event loop after session end",
                                    run_id,
                                )
                                break

                        except json.JSONDecodeError:
                            logger.warning(
                                "Run %s: Failed to parse WebSocket message: %s",
                                run_id,
                                msg.data[:100],
                            )
                    elif msg.type == aiohttp.WSMsgType.ERROR:
                        logger.error(
                            "Run %s: WebSocket error: %s", run_id, ws.exception()
                        )
                        break
                    elif msg.type == aiohttp.WSMsgType.CLOSED:
                        logger.info(
                            "Run %s: WebSocket closed by remote, last event count: %d",
                            run_id,
                            event_count,
                        )
                        break

            except Exception as e:
                logger.error("Run %s: Error reading from WebSocket: %s", run_id, e)
                raise
            finally:
                logger.info(
                    "Run %s: Event stream ended after %d events", run_id, event_count
                )

        yield _iter_stream()

    except Exception as e:
        logger.error("Run %s: Error in ECS launcher: %s", run_id, e)
        raise
    finally:
        # Clean up
        if ws and not ws.closed:
            await ws.close()
        await ws_session.close()

        # Send WARM_POOL_RESET command before releasing back to pool
        try:
            logger.info(
                "Run %s: Sending WARM_POOL_RESET to runner %s before pool release",
                run_id,
                session_id,
            )

            # Connect briefly to send reset command
            reset_session = aiohttp.ClientSession()
            reset_ws = None
            try:
                reset_ws = await reset_session.ws_connect(steps_ws_url)
                reset_cmd = {
                    "type": "WARM_POOL_RESET",
                    "id": f"reset-{run_id}-{int(asyncio.get_event_loop().time())}",
                }
                await reset_ws.send_json(reset_cmd)

                # Wait for acknowledgment or timeout
                try:

                    async def wait_for_ack() -> None:
                        async for msg in reset_ws:
                            if msg.type == aiohttp.WSMsgType.TEXT:
                                event = json.loads(msg.data)
                                if (
                                    event.get("event") == "command_status"
                                    and event.get("actionId") == reset_cmd["id"]
                                ):
                                    logger.info(
                                        "Run %s: WARM_POOL_RESET completed with status: %s",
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

        # Release the runner back to the pool
        try:
            await _release_to_idle(meta)
            logger.info(
                "Run %s: Released runner %s back to warm pool", run_id, session_id
            )
        except Exception as e:
            logger.error("Run %s: Failed to release runner to pool: %s", run_id, e)
