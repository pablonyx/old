"""WebSocket wrapper for runner-v2 protocol conversion."""
import json
import logging
from typing import Any, Dict

from backend.app.core.types import CommandResult, RunnerEvent

logger = logging.getLogger(__name__)


class RunnerV2WebSocketWrapper:
    """Wraps runner-v2 WebSocket to match TestGeneratorAgent expectations."""

    def __init__(self, ws: Any) -> None:
        self.ws = ws
        self._closed = False

    async def send(self, message: str) -> None:
        """Send a command in runner-v2 format."""
        await self.send_json(json.loads(message))

    async def send_json(self, data: RunnerEvent) -> None:
        """Send a JSON command."""
        try:
            # TestGeneratorAgent sends wrapped commands like {"cmd": {...}}
            if "cmd" in data:
                # Extract the actual command
                cmd = data["cmd"]
                logger.debug(
                    f"[WebSocket Wrapper] Received wrapped command: {json.dumps(cmd, indent=2)}"
                )

                # Convert to runner-v2 server's expected format
                # The command already has 'verb' field, use it directly
                verb = cmd.get("verb", cmd.get("type", "UNKNOWN"))
                if verb == "UNKNOWN":
                    logger.warning(
                        f"[WebSocket Wrapper] No verb or type found in command, defaulting to UNKNOWN. Command keys: {list(cmd.keys())}"
                    )

                args = {
                    k: v
                    for k, v in cmd.items()
                    if k not in ["verb", "type", "id", "timestamp"]
                }
                execute_msg = {
                    "type": "execute",
                    "payload": {
                        "verb": verb,
                        "id": cmd.get("id"),
                        "args": args,
                        "targetTab": 0,
                        "meta": {
                            "userVisibleTitle": verb,
                            "compiledFrom": "nl_execution",
                        },
                    },
                }
                logger.info(
                    f"[WebSocket Wrapper] Sending execute command to runner: {json.dumps(execute_msg, indent=2)}"
                )
                await self.ws.send(json.dumps(execute_msg))
            else:
                # Direct command format
                logger.debug(
                    f"[WebSocket Wrapper] Received direct command: {json.dumps(data, indent=2)}"
                )

                verb = data.get("verb", data.get("type", "UNKNOWN"))
                if verb == "UNKNOWN":
                    logger.warning(
                        f"[WebSocket Wrapper] No verb or type found in direct command, defaulting to UNKNOWN. Command keys: {list(data.keys())}"
                    )

                args = {
                    k: v
                    for k, v in data.items()
                    if k not in ["type", "id", "verb", "timestamp"]
                }
                execute_msg = {
                    "type": "execute",
                    "payload": {
                        "verb": verb,
                        "id": data.get("id"),
                        "args": args,
                        "targetTab": 0,
                        "meta": {
                            "userVisibleTitle": verb,
                            "compiledFrom": "nl_execution",
                        },
                    },
                }
                logger.info(
                    f"[WebSocket Wrapper] Sending execute command to runner: {json.dumps(execute_msg, indent=2)}"
                )
                await self.ws.send(json.dumps(execute_msg))

        except Exception as e:
            logger.error(f"Error sending command: {e}")
            raise

    async def recv(self) -> str:
        """Receive a response and convert to expected format."""
        msg = await self.ws.recv()
        return str(msg)

    async def recv_json(self) -> Dict[str, Any]:
        """Receive a JSON response."""
        return await self.receive_json()  # type: ignore[no-any-return]

    async def receive_json(self) -> CommandResult:
        """Receive and parse JSON response."""
        try:
            msg = await self.ws.recv()
            data = json.loads(msg)
            logger.info(
                f"[WebSocket Wrapper] Received from runner: {json.dumps(data, indent=2)}"
            )

            # Handle different response formats from runner-v2
            if data.get("type") == "connected":
                # Handshake message, skip it
                logger.debug("Received handshake, waiting for next message")
                return await self.receive_json()

            elif data.get("id") and data.get("verb") and "status" in data:
                # This is a RunResult from the WebSocket server
                # Convert to TestGeneratorAgent's expected format
                response = {
                    "event": "command_status",
                    "cmd": {"id": data.get("id"), "verb": data.get("verb")},
                    "id": data.get("id"),
                    "verb": data.get("verb"),
                    "status": "success" if data.get("status") == "passed" else "failed",
                    "success": data.get("status") == "passed",
                    "error": data.get("error"),
                    "data": data.get("store", {}),  # Runner-v2 puts data in store
                    "store": data.get("store", {}),
                }

                # Handle special cases for GET_PAGE_INFO
                if data.get("verb") == "GET_PAGE_INFO" and data.get("store"):
                    store = data["store"]
                    response["data"]["page_info"] = {
                        "url": store.get("url", ""),
                        "title": store.get("title", ""),
                        "viewport": store.get("viewport", {}),
                        "domSnapshot": store.get("domSnapshot", ""),
                    }

                # Handle screenshots
                if data.get("store", {}).get("screenshot"):
                    response["screenshot"] = data["store"]["screenshot"]

                logger.debug(
                    f"Converted RunResult to command_status: {json.dumps(response)[:200]}..."
                )
                return response

            elif data.get("event") == "command_status":
                # This might be from control client (shouldn't happen with server)
                # Pass through with normalization
                return dict(data)

            elif data.get("event"):
                # This is an event message (like frame, log, etc), pass through
                return dict(data)

            else:
                # Unknown format, log and try to adapt
                logger.warning(f"Unknown response format: {data}")
                response = {
                    "event": "unknown",
                    "status": "error",
                    "data": data,
                    "success": False,
                    "error": "Unknown response format",
                }
                return response

        except Exception as e:
            logger.error(f"Error receiving response: {e}")
            raise

    async def close(self) -> None:
        """Close the WebSocket connection."""
        if not self._closed:
            await self.ws.close()
            self._closed = True

    @property
    def closed(self) -> bool:
        """Check if WebSocket is closed."""
        return bool(self.ws.closed)
