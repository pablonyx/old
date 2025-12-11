"""
Proxy service for local CLI connections to cloud Studio.

This allows developers to run tests on localhost URLs from cloud Studio
by establishing an outbound connection from their CLI to our backend.
"""
import json
import time
from dataclasses import dataclass
from datetime import datetime
from typing import Any, Dict, List, Optional, Set, cast

from fastapi import WebSocket
from redis.asyncio import Redis
from starlette.websockets import WebSocketState

from backend.app.core.category_logger import LogCategory, get_logger
from backend.app.redis_client import get_redis

logger = get_logger(__name__)

# Redis client will be initialized on first use
_redis_client = None


async def _get_redis() -> Redis:
    """Get or create Redis client."""
    global _redis_client
    if _redis_client is None:
        _redis_client = await get_redis()
    return _redis_client  # type: ignore[no-any-return]


@dataclass
class ProxyConnection:
    """Represents a CLI proxy connection."""

    cli_ws: WebSocket
    api_key: str
    org_id: str
    connected_at: datetime
    last_ping: datetime
    session_ids: Set[str]  # Sessions this CLI is handling
    capabilities: Optional[Dict[str, bool]] = None  # CLI reported capabilities

    def __post_init__(self) -> None:
        if self.capabilities is None:
            self.capabilities = {}


class ProxyManager:
    """Manages proxy connections from local CLIs."""

    def __init__(self) -> None:
        self.connections: Dict[str, ProxyConnection] = {}
        self.session_to_proxy: Dict[str, str] = {}  # session_id -> proxy_id

    async def register_cli(
        self, websocket: WebSocket, api_key: str, org_id: str
    ) -> str:
        """Register a new CLI connection."""
        proxy_id = f"proxy-{org_id}-{int(time.time())}-{len(self.connections)}"

        connection = ProxyConnection(
            cli_ws=websocket,
            api_key=api_key,
            org_id=org_id,
            connected_at=datetime.utcnow(),
            last_ping=datetime.utcnow(),
            session_ids=set(),
        )

        self.connections[proxy_id] = connection

        # Store in Redis for cross-process access
        redis_client = await _get_redis()
        await redis_client.setex(
            f"proxy:connection:{proxy_id}",
            300,  # 5 minute TTL
            json.dumps(
                {
                    "org_id": org_id,
                    "connected_at": connection.connected_at.isoformat(),
                    "status": "connected",
                }
            ),
        )

        logger.info(f"Registered CLI proxy {proxy_id} for org {org_id}")
        return proxy_id

    async def unregister_cli(self, proxy_id: str) -> None:
        """Remove a CLI connection."""
        if proxy_id in self.connections:
            connection = self.connections[proxy_id]

            # Clean up session mappings
            redis_client = await _get_redis()
            for session_id in connection.session_ids:
                self.session_to_proxy.pop(session_id, None)
                await redis_client.delete(f"proxy:session:{session_id}")

            # Remove connection
            del self.connections[proxy_id]
            await redis_client.delete(f"proxy:connection:{proxy_id}")

            logger.info(f"Unregistered CLI proxy {proxy_id}")

    async def assign_session_to_proxy(
        self, session_id: str, org_id: str
    ) -> Optional[str]:
        """Assign a session to an available proxy for the organization."""
        # Find available proxy for this org
        for proxy_id, connection in self.connections.items():
            if connection.org_id == org_id:
                # Check if CLI is still connected
                if connection.cli_ws.client_state == WebSocketState.CONNECTED:
                    # Reserve the mapping, but DON'T mark it as started yet
                    self.session_to_proxy[session_id] = proxy_id

                    # Store in Redis
                    redis_client = await _get_redis()
                    await redis_client.setex(
                        f"proxy:session:{session_id}", 3600, proxy_id  # 1 hour TTL
                    )

                    logger.info(f"Assigned session {session_id} to proxy {proxy_id}")
                    return proxy_id

        logger.warning(f"No available proxy for org {org_id}")
        return None

    async def get_proxy_for_session(self, session_id: str) -> Optional[ProxyConnection]:
        """Get the proxy connection handling a specific session."""
        # Check memory first
        proxy_id = self.session_to_proxy.get(session_id)

        # Fall back to Redis
        if not proxy_id:
            redis_client = await _get_redis()
            proxy_id_bytes = await redis_client.get(f"proxy:session:{session_id}")
            if proxy_id_bytes:
                proxy_id = (
                    proxy_id_bytes.decode("utf-8")
                    if isinstance(proxy_id_bytes, bytes)
                    else proxy_id_bytes
                )

        if proxy_id and proxy_id in self.connections:
            return self.connections[proxy_id]

        return None

    async def forward_to_cli(self, session_id: str, message: Dict[str, Any]) -> bool:
        """Forward a message to the CLI handling this session."""
        logger.info(
            f"forward_to_cli called for session {session_id}, message type: {message.get('type')}"
        )
        proxy = await self.get_proxy_for_session(session_id)

        if proxy and proxy.cli_ws.client_state == WebSocketState.CONNECTED:
            try:
                # Add session ID to message
                message["sessionId"] = session_id

                # Check if this is the first message for this session
                if session_id not in proxy.session_ids:
                    # 1️⃣ create the browser first
                    start_msg = {
                        "type": "start_session",
                        "sessionId": session_id,
                        "startUrl": message.get("url")
                        or message.get("href")
                        or "http://localhost:3000",
                    }
                    await proxy.cli_ws.send_text(json.dumps(start_msg))
                    proxy.session_ids.add(session_id)

                    # let the CLI know which id to tag its frames with
                    await proxy.cli_ws.send_text(
                        json.dumps({"type": "SESSION_ID", "sessionId": session_id})
                    )

                    # 2️⃣ if the *original* request was start_screencast,
                    #    wait a moment so the browser exists, then send it.
                    if message.get("type") == "start_screencast":
                        import asyncio

                        await asyncio.sleep(1)  # 1-second grace period
                    elif message.get("type") in ["goto", "navigate", "NAVIGATE"]:
                        # navigation already handled by start_session
                        return True

                # finally forward the original message (maybe after the sleep)
                await proxy.cli_ws.send_text(json.dumps(message))
                logger.info(
                    f"Forwarded {message.get('type', 'unknown')} message to CLI for session {session_id}"
                )
                return True
            except Exception as e:
                # Check if this is the specific "not connected" error
                if "WebSocket is not connected" in str(e):
                    logger.warning(
                        f"WebSocket closed during message send for session {session_id}"
                    )
                else:
                    logger.error(f"Failed to forward message to CLI: {e}")
                return False
        else:
            logger.warning(
                f"No proxy found for session {session_id} or proxy not connected"
            )

        return False

    async def handle_cli_message(self, proxy_id: str, message: Dict[str, Any]) -> None:
        """Handle a message from a CLI."""
        if proxy_id not in self.connections:
            logger.warning(f"Message from unknown proxy {proxy_id}")
            return

        connection = self.connections[proxy_id]

        # ------------------------------------------------------------------
        # 🔀  NORMALISE new-protocol ➜ legacy for Studio compatibility
        # ------------------------------------------------------------------
        def to_legacy(msg: Dict[str, Any]) -> Dict[str, Any]:
            """Convert runner-protocol messages to Studio's legacy format."""
            t = msg.get("type") or msg.get("event")
            if t == "runner.screencastFrame":
                legacy = {
                    "event": "frame",
                    "data": msg.get("data"),
                    "metadata": msg.get("metadata"),
                    "timestamp": msg.get("timestamp"),
                }
                logger.debug(
                    "[proxy] mapped screencastFrame → frame " "(bytes=%s ts=%s)",
                    len(legacy.get("data", "") or ""),
                    legacy.get("timestamp"),
                )
                return legacy  # no "type" key → Studio accepts it

            if t == "runner.domSnapshot":
                legacy = {
                    "event": "domSnapshot",
                    "html": msg.get("html"),
                    "url": msg.get("url"),
                    "timestamp": msg.get("timestamp"),
                }
                logger.debug(
                    "[proxy] mapped domSnapshot → domSnapshot "
                    "(html chars=%s url=%s)",
                    len(legacy.get("html", "") or ""),
                    legacy.get("url"),
                )
                return legacy

            return msg

        message = to_legacy(message)
        logger.debug(
            "[proxy] after-mapping message keys=%s for proxy=%s",
            list(message.keys()),
            proxy_id,
        )
        # If we produced an `event`, ensure `type` does not confuse the UI
        if "event" in message and "type" in message:
            message.pop("type", None)
            logger.debug(
                "[proxy] removed stale message",
                category=LogCategory.WORKER,
                event=message.get("event"),
            )

        # Handle different message types
        msg_type = message.get("type") or message.get("event")

        if msg_type == "ping":
            # Update last ping time
            connection.last_ping = datetime.utcnow()
            # Echo back pong
            await connection.cli_ws.send_text(json.dumps({"type": "pong"}))

        elif msg_type == "capabilities":
            # CLI is reporting its capabilities
            capabilities = message.get("features", {})
            connection.capabilities = capabilities
            logger.info(f"Proxy {proxy_id} reported capabilities: {capabilities}")
            # Store in Redis for persistence
            redis_client = await _get_redis()
            await redis_client.setex(
                f"proxy:capabilities:{proxy_id}", 3600, json.dumps(capabilities)
            )

        elif msg_type == "register_session":
            # CLI is ready to handle a specific session
            session_id = message.get("sessionId")
            if session_id:
                connection.session_ids.add(session_id)
                self.session_to_proxy[session_id] = proxy_id
                redis_client = await _get_redis()
                await redis_client.setex(f"proxy:session:{session_id}", 3600, proxy_id)

        else:
            # Forward other messages to the appropriate handler
            session_id = message.get("sessionId")

            # ▶ Fallback: CLI sent a frame/command with an
            #   unknown or stale sessionId → substitute the newest one
            if (
                (not session_id or session_id not in self.session_to_proxy)
                and proxy_id in self.connections
                and self.connections[proxy_id].session_ids
            ):
                # pick the most recently registered session
                session_id = list(self.connections[proxy_id].session_ids)[-1]
                message["sessionId"] = session_id
                logger.warning(
                    "Re-mapped message from proxy %s to session %s (auto-fix)",
                    proxy_id,
                    session_id,
                )

            # Import here to avoid circular dependency!
            from backend.app.features.worker.service import _CONNECTIONS

            # Forward message to step fans (Studio connections)
            if session_id in _CONNECTIONS:
                fans = list(_CONNECTIONS[session_id]["step_fans"])
                logger.debug(
                    "[proxy] broadcasting %s to %s fan(s) for session %s",
                    message.get("event") or message.get("type"),
                    len(fans),
                    session_id,
                )
                logger.info(
                    f"Forwarding proxy message to {len(fans)} step fans for session {session_id}"
                )

                for fan in fans:
                    try:
                        await fan.send_text(json.dumps(message))
                    except Exception as e:
                        logger.error(f"Failed to forward to step fan: {e}")
                        _CONNECTIONS[session_id]["step_fans"].discard(fan)
            else:
                logger.warning(f"No step fans connected for session {session_id}")

    async def get_available_proxies(self, org_id: str) -> List[Dict[str, Any]]:
        """Get list of available proxies for an organization."""
        available = []

        for proxy_id, connection in self.connections.items():
            if (
                connection.org_id == org_id
                and connection.cli_ws.client_state == WebSocketState.CONNECTED
            ):
                available.append(
                    {
                        "proxy_id": proxy_id,
                        "connected_at": connection.connected_at.isoformat(),
                        "sessions": len(connection.session_ids),
                        "last_ping": connection.last_ping.isoformat(),
                    }
                )

        return available

    async def get_capabilities(self, proxy_id: Optional[str] = None) -> Dict[str, bool]:
        """Get capabilities of a specific proxy or aggregate capabilities."""
        if proxy_id:
            # Get specific proxy capabilities
            if proxy_id in self.connections:
                caps = self.connections[proxy_id].capabilities
                return caps if caps is not None else {}
            # Check Redis
            redis_client = await _get_redis()
            caps_json = await redis_client.get(f"proxy:capabilities:{proxy_id}")
            if caps_json:
                caps_data = (
                    caps_json.decode("utf-8")
                    if isinstance(caps_json, bytes)
                    else caps_json
                )
                return cast(Dict[str, bool], json.loads(caps_data))
            return {}

        # Aggregate capabilities across all proxies
        all_capabilities: Dict[str, bool] = {}
        for conn in self.connections.values():
            if conn.capabilities:
                for feature, supported in conn.capabilities.items():
                    all_capabilities[feature] = (
                        all_capabilities.get(feature, False) or supported
                    )

        return all_capabilities

    async def cleanup_stale_connections(self) -> None:
        """Remove stale connections periodically."""
        stale_threshold = 300  # 5 minutes
        current_time = datetime.utcnow()

        stale_proxies = []
        for proxy_id, connection in self.connections.items():
            time_since_ping = (current_time - connection.last_ping).total_seconds()

            if time_since_ping > stale_threshold:
                stale_proxies.append(proxy_id)

        for proxy_id in stale_proxies:
            logger.info(f"Removing stale proxy {proxy_id}")
            await self.unregister_cli(proxy_id)


# Global proxy manager instance
proxy_manager = ProxyManager()
