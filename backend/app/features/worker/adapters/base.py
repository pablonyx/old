import asyncio
from abc import ABC, abstractmethod
from datetime import datetime
from typing import Any, Awaitable, Callable, Dict, Optional


class RunnerAdapter(ABC):
    """Base adapter for all runner types"""

    def __init__(self, session_id: str):
        self.session_id = session_id
        self.capabilities: Dict[str, bool] = {}
        self._message_handlers: Dict[
            str, Callable[[Dict[str, Any]], Awaitable[None]]
        ] = {}
        self._connected = False

    @abstractmethod
    async def connect(self) -> None:
        """Establish connection to the runner"""
        pass

    @abstractmethod
    async def disconnect(self) -> None:
        """Close connection to the runner"""
        pass

    @abstractmethod
    async def send(self, message: Dict[str, Any]) -> None:
        """Send a message to the runner"""
        pass

    @abstractmethod
    async def receive(self) -> Optional[Dict[str, Any]]:
        """Receive a message from the runner"""
        pass

    def is_connected(self) -> bool:
        """Check if runner is connected"""
        return self._connected

    def get_capabilities(self) -> Dict[str, bool]:
        """Get runner capabilities"""
        return self.capabilities

    def on_message(
        self, message_type: str, handler: Callable[[Dict[str, Any]], Awaitable[None]]
    ) -> None:
        """Register a message handler"""
        self._message_handlers[message_type] = handler

    async def _handle_message(self, message: Dict[str, Any]) -> None:
        """Handle incoming message"""
        message_type = message.get("type")
        if message_type in self._message_handlers:
            await self._message_handlers[message_type](message)

    def _add_metadata(self, message: Dict[str, Any]) -> Dict[str, Any]:
        """Add metadata to outgoing messages"""
        if "id" not in message:
            message["id"] = str(asyncio.create_task(asyncio.sleep(0)).get_name())
        if "timestamp" not in message:
            message["timestamp"] = int(datetime.now().timestamp() * 1000)
        if "sessionId" not in message:
            message["sessionId"] = self.session_id
        return message
