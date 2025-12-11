import asyncio
import json
from typing import Any, Dict, Optional

from backend.app.core.category_logger import get_logger

from ..proxy import ProxyConnection
from .base import RunnerAdapter

logger = get_logger(__name__)


class CLIRunnerAdapter(RunnerAdapter):
    """Adapter for CLI runners connected via proxy"""

    def __init__(
        self, session_id: str, proxy_connection: ProxyConnection, proxy_id: str
    ):
        super().__init__(session_id)
        self.proxy = proxy_connection
        self.proxy_id = proxy_id
        self._receive_queue: asyncio.Queue[Dict[str, Any]] = asyncio.Queue()

    async def connect(self) -> None:
        """CLI runners are already connected via proxy"""
        self._connected = True

        # Set capabilities based on CLI features
        self.capabilities = {
            "location": True,
            "fileUpload": True,
            "multiTab": False,  # CLI is single-tab for now
            "networkThrottle": False,
            "authentication": True,
            "recording": True,
        }

        # Start listening for messages
        asyncio.create_task(self._listen_for_messages())

    async def disconnect(self) -> None:
        """Mark as disconnected"""
        self._connected = False

    async def send(self, message: Dict[str, Any]) -> None:
        """Send message via proxy connection"""
        if not self._connected:
            raise ConnectionError("Runner not connected")

        # Add metadata
        message = self._add_metadata(message)

        # Send via proxy
        await self.proxy.cli_ws.send_text(json.dumps(message))

    async def receive(self) -> Optional[Dict[str, Any]]:
        """Receive message from queue"""
        try:
            message = await asyncio.wait_for(self._receive_queue.get(), timeout=1.0)
            return dict(message)
        except asyncio.TimeoutError:
            return None

    async def _listen_for_messages(self) -> None:
        """Listen for messages from CLI via proxy"""
        try:
            while self._connected and self.proxy.cli_ws:
                # This would normally come from the proxy message router
                # For now, we'll simulate it
                await asyncio.sleep(0.1)

        except Exception as e:
            logger.error(f"Error in CLI message listener: {e}")
            self._connected = False

    def get_proxy_id(self) -> str:
        """Get proxy connection ID"""
        return self.proxy_id

    def get_org_id(self) -> str:
        """Get organization ID"""
        return self.proxy.org_id
