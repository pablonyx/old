"""WebSocket connection manager for studio sessions."""

import asyncio
from typing import Any, Callable, Dict

from fastapi import WebSocket

from backend.app.core.category_logger import LogCategory, get_logger

logger = get_logger(__name__)


class WebSocketManager:
    """Manages WebSocket connections for studio sessions."""

    def __init__(self) -> None:
        # Map session_id to WebSocket connections
        self._control_connections: Dict[str, WebSocket] = {}
        self._steps_connections: Dict[str, WebSocket] = {}

        # Map session_id to message handlers
        self._message_handlers: Dict[str, Callable[[Dict[str, Any]], None]] = {}

        # Lock for thread-safe operations
        self._lock = asyncio.Lock()

    async def connect_control(self, session_id: str, websocket: WebSocket) -> None:
        """Register a control channel WebSocket connection."""
        async with self._lock:
            self._control_connections[session_id] = websocket
            logger.info(
                "Control WebSocket connected",
                category=LogCategory.API,
                session_id=session_id,
            )

    async def connect_steps(self, session_id: str, websocket: WebSocket) -> None:
        """Register a steps channel WebSocket connection."""
        async with self._lock:
            self._steps_connections[session_id] = websocket
            logger.info(
                "Steps WebSocket connected",
                category=LogCategory.API,
                session_id=session_id,
            )

    async def disconnect_control(self, session_id: str) -> None:
        """Remove a control channel WebSocket connection."""
        async with self._lock:
            if session_id in self._control_connections:
                del self._control_connections[session_id]
                logger.info(
                    "Control WebSocket disconnected",
                    category=LogCategory.API,
                    session_id=session_id,
                )

    async def disconnect_steps(self, session_id: str) -> None:
        """Remove a steps channel WebSocket connection."""
        async with self._lock:
            if session_id in self._steps_connections:
                del self._steps_connections[session_id]
                logger.info(
                    "Steps WebSocket disconnected",
                    category=LogCategory.API,
                    session_id=session_id,
                )

    async def send_to_control(self, session_id: str, message: Dict[str, Any]) -> bool:
        """Send a message to the control channel for a session."""
        async with self._lock:
            ws = self._control_connections.get(session_id)
            if ws:
                try:
                    await ws.send_json(message)
                    return True
                except Exception as e:
                    logger.error(
                        "Failed to send to control channel",
                        category=LogCategory.API,
                        error=str(e),
                    )
                    # Clean up broken connection
                    del self._control_connections[session_id]
            return False

    async def send_to_steps(self, session_id: str, message: Dict[str, Any]) -> bool:
        """Send a message to the steps channel for a session."""
        async with self._lock:
            ws = self._steps_connections.get(session_id)
            if ws:
                try:
                    await ws.send_json(message)
                    return True
                except Exception as e:
                    logger.error(
                        "Failed to send to steps channel",
                        category=LogCategory.API,
                        error=str(e),
                    )
                    # Clean up broken connection
                    del self._steps_connections[session_id]
            return False

    def register_message_handler(
        self, session_id: str, handler: Callable[[Dict[str, Any]], None]
    ) -> None:
        """Register a message handler for a session."""
        self._message_handlers[session_id] = handler
        logger.info(
            "Message handler registered",
            category=LogCategory.API,
            session_id=session_id,
        )

    def unregister_message_handler(self, session_id: str) -> None:
        """Remove a message handler for a session."""
        if session_id in self._message_handlers:
            del self._message_handlers[session_id]
            logger.info(
                "Message handler unregistered",
                category=LogCategory.API,
                session_id=session_id,
            )

    async def handle_control_message(
        self, session_id: str, message: Dict[str, Any]
    ) -> None:
        """Handle a message from the control channel."""
        # Check if there's a registered handler
        handler = self._message_handlers.get(session_id)
        if handler:
            try:
                handler(message)
            except Exception as e:
                logger.error(
                    "Error in message handler", category=LogCategory.API, error=str(e)
                )

        # Forward command_status responses to any waiting agents
        if message.get("event") == "command_status":
            # This will be picked up by the RunnerProxy
            pass

    def has_control_connection(self, session_id: str) -> bool:
        """Check if a control connection exists for the session."""
        return session_id in self._control_connections

    def has_steps_connection(self, session_id: str) -> bool:
        """Check if a steps connection exists for the session."""
        return session_id in self._steps_connections


# Global instance
manager: WebSocketManager = WebSocketManager()
