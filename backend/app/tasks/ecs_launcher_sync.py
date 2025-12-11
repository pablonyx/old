"""ECS launcher with sync Redis operations for Celery tasks.

This launcher uses synchronous Redis operations to avoid event loop conflicts
when called from Celery tasks that use asyncio.run().
"""
import asyncio
import json
import logging
from contextlib import asynccontextmanager
from typing import Any, AsyncIterator, Dict, List, Optional

import aiohttp

from backend.app.core.config import settings

# Centralized pool service
from backend.app.features.worker.pool_service import lease as pool_lease
from backend.app.features.worker.pool_service import (
    release_by_warm_id as pool_release_by_warm_id,
)

logger = logging.getLogger("ecs_launcher_sync")


@asynccontextmanager
async def launch(
    run_id: str,
    cmds: List[Dict[str, Any]],
    env: Optional[Dict[str, str]] = None,
    files_dir: Optional[str] = None,
    base_url: Optional[str] = None,
) -> AsyncIterator[AsyncIterator[Dict[str, Any]]]:
    """Launch using a warm pool runner via WebSocket for ECS environments.

    This version uses sync Redis operations to avoid event loop conflicts.
    """
    logger.info("Run %s: ECS launcher - leasing runner from warm pool", run_id)

    # Lease a runner from the warm pool via centralized pool service
    meta = await pool_lease()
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

        # Release the runner back to the pool via centralized pool service
        try:
            if session_id:
                await pool_release_by_warm_id(session_id)
            logger.info(
                "Run %s: Released runner %s back to warm pool", run_id, session_id
            )
        except Exception as e:
            logger.error("Run %s: Failed to release runner to pool: %s", run_id, e)
