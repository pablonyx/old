"""
Temporary WebSocket-based run executor that works with existing infrastructure.
This connects to the worker service via HTTP/WebSocket to execute tests.
"""

import json
import logging
from typing import Any, AsyncIterator, Dict, List

import aiohttp

from backend.app.core.config import settings

logger = logging.getLogger("run_executor_websocket")


async def execute_via_websocket(
    run_id: str, commands: List[Dict[str, Any]], env_vars: Dict[str, str]
) -> AsyncIterator[Dict[str, Any]]:
    """Execute test commands via the worker WebSocket API."""

    # Start a worker session
    api_url = "http://localhost:8000/api/v1/worker/session"
    if not settings.LOCAL_DEV:
        api_host = settings.API_PUBLIC_HOST or "api.withkeystone.com"
        api_url = f"https://{api_host}/api/v1/worker/session"

    async with aiohttp.ClientSession() as session:
        # Start a worker session
        start_data = {
            "session_id": run_id,
            "headless_mode": True,
            "start_url": env_vars.get("START_URL", ""),
        }

        logger.info(f"Run {run_id}: Starting worker session via HTTP API")

        try:
            async with session.post(api_url, json=start_data) as resp:
                if resp.status != 200:
                    error_text = await resp.text()
                    logger.error(f"Run {run_id}: Failed to start session: {error_text}")
                    raise RuntimeError(f"Failed to start worker session: {error_text}")

                session_data = await resp.json()
                session_id = session_data.get("sessionId", run_id)
                logger.info(f"Run {run_id}: Worker session started: {session_id}")

        except Exception as e:
            logger.error(f"Run {run_id}: Error starting session: {e}")
            raise

        # Connect to the steps WebSocket
        ws_url = f"wss://{api_host}/api/v1/ws/steps/{session_id}"
        logger.info(f"Run {run_id}: Connecting to WebSocket: {ws_url}")

        try:
            async with session.ws_connect(ws_url) as ws:
                logger.info(f"Run {run_id}: WebSocket connected")

                # Send environment setup
                if env_vars:
                    env_msg = {"type": "ENV_SETUP", "env": env_vars}
                    await ws.send_json(env_msg)

                # Send all commands
                for i, cmd in enumerate(commands):
                    await ws.send_json(cmd)
                    logger.debug(f"Run {run_id}: Sent command {i+1}/{len(commands)}")

                logger.info(f"Run {run_id}: All commands sent, reading events")

                # Read events
                event_count = 0
                async for msg in ws:
                    if msg.type == aiohttp.WSMsgType.TEXT:
                        try:
                            event = json.loads(msg.data)
                            event_count += 1
                            yield event

                            # Check for session end
                            if event.get(
                                "event"
                            ) == "command_status" and "session-end-" in event.get(
                                "actionId", ""
                            ):
                                logger.info(
                                    f"Run {run_id}: Session end received after {event_count} events"
                                )
                                break

                        except json.JSONDecodeError:
                            logger.warning(
                                f"Run {run_id}: Failed to parse message: {msg.data[:100]}"
                            )
                    elif msg.type == aiohttp.WSMsgType.ERROR:
                        logger.error(f"Run {run_id}: WebSocket error: {ws.exception()}")
                        break
                    elif msg.type == aiohttp.WSMsgType.CLOSED:
                        logger.info(f"Run {run_id}: WebSocket closed")
                        break

        finally:
            # Stop the session
            stop_url = f"https://{api_host}/api/v1/worker/session/{session_id}"
            try:
                async with session.delete(stop_url) as resp:
                    logger.info(
                        f"Run {run_id}: Session stopped with status {resp.status}"
                    )
            except Exception as e:
                logger.error(f"Run {run_id}: Failed to stop session: {e}")
