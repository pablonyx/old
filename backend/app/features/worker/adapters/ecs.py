import asyncio
from typing import Any, Dict, Optional

from fastapi import WebSocket

from backend.app.core.category_logger import get_logger

from .base import RunnerAdapter

logger = get_logger(__name__)


class ECSRunnerAdapter(RunnerAdapter):
    """Adapter for ECS container runners"""

    def __init__(self, session_id: str, control_ws: Optional[WebSocket], task_arn: str):
        super().__init__(session_id)
        self.control_ws = control_ws
        self.task_arn = task_arn
        self._receive_queue: asyncio.Queue[Dict[str, Any]] = asyncio.Queue()

    async def connect(self) -> None:
        """ECS runners connect via control WebSocket"""
        self._connected = True

        # Set default capabilities for ECS runners
        self.capabilities = {
            "location": True,
            "fileUpload": True,
            "multiTab": True,
            "networkThrottle": True,
            "authentication": True,
            "recording": True,
        }

        # Start listening for messages
        asyncio.create_task(self._listen_for_messages())

    async def disconnect(self) -> None:
        """Close WebSocket connection"""
        self._connected = False
        if self.control_ws:
            await self.control_ws.close()

    async def send(self, message: Dict[str, Any]) -> None:
        """Send message via control WebSocket"""
        if not self._connected:
            raise ConnectionError("Runner not connected")

        # Add metadata
        message = self._add_metadata(message)

        # Send via WebSocket
        if self.control_ws:
            await self.control_ws.send_json(message)

    async def receive(self) -> Optional[Dict[str, Any]]:
        """Receive message from queue"""
        try:
            message = await asyncio.wait_for(self._receive_queue.get(), timeout=1.0)
            return dict(message)
        except asyncio.TimeoutError:
            return None

    async def _listen_for_messages(self) -> None:
        """Listen for messages from control WebSocket"""
        try:
            while self._connected and self.control_ws:
                message = await self.control_ws.receive_json()

                # Put in receive queue
                await self._receive_queue.put(message)

                # Also handle via registered handlers
                await self._handle_message(message)

        except Exception as e:
            logger.error(f"Error in ECS message listener: {e}")
            self._connected = False

    def get_task_arn(self) -> str:
        """Get ECS task ARN"""
        return self.task_arn
