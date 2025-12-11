"""Shared PubSub connection manager to prevent Redis connection exhaustion.

This module provides a centralized way to manage Redis PubSub connections,
ensuring we don't create too many connections and exhaust the Redis connection pool.
"""

import asyncio
from typing import Any, Awaitable, Callable, Dict, Optional, Set

import redis.asyncio as redis
import structlog

from backend.app.redis_client import get_redis

logger = structlog.get_logger(__name__)

# Maximum number of pubsub connections
MAX_PUBSUB_CONNECTIONS = 10  # Keep this low since each pubsub can handle many channels


class PubSubManager:
    """Manages shared PubSub connections to prevent connection exhaustion."""

    def __init__(self) -> None:
        self._pubsubs: list[redis.client.PubSub] = []
        self._channel_to_pubsub: Dict[str, redis.client.PubSub] = {}
        self._pubsub_to_channels: Dict[redis.client.PubSub, Set[str]] = {}
        self._listeners: Dict[str, list[Callable[[str, Any], Awaitable[None]]]] = {}
        self._listener_tasks: list[asyncio.Task[None]] = []
        self._lock = asyncio.Lock()
        self._started = False

    async def start(self) -> None:
        """Start the PubSub manager."""
        self._started = True
        logger.info("[PUBSUB] PubSub manager started")

    async def stop(self) -> None:
        """Stop the PubSub manager and clean up all connections."""
        self._started = False

        # Cancel all listener tasks
        for task in self._listener_tasks:
            if not task.done():
                task.cancel()
                try:
                    await task
                except asyncio.CancelledError:
                    pass

        # Close all pubsub connections
        for pubsub in self._pubsubs:
            try:
                await pubsub.close()
            except Exception as e:
                logger.error(f"[PUBSUB] Error closing pubsub: {e}")

        self._pubsubs.clear()
        self._channel_to_pubsub.clear()
        self._pubsub_to_channels.clear()
        self._listeners.clear()
        self._listener_tasks.clear()

        logger.info("[PUBSUB] PubSub manager stopped")

    async def subscribe(
        self, channel: str, callback: Callable[[str, Any], Awaitable[None]]
    ) -> None:
        """Subscribe to a channel with a callback.

        Args:
            channel: The Redis channel to subscribe to
            callback: Function to call when messages are received
        """
        async with self._lock:
            # Add callback to listeners
            if channel not in self._listeners:
                self._listeners[channel] = []
            self._listeners[channel].append(callback)

            # Check if already subscribed
            if channel in self._channel_to_pubsub:
                logger.debug(f"[PUBSUB] Already subscribed to {channel}")
                return

            # Find a pubsub with capacity or create new one
            pubsub = await self._get_or_create_pubsub()

            # Subscribe to the channel
            await pubsub.subscribe(channel)
            logger.info(f"[PUBSUB] Subscribed to {channel}")

            # Track the mapping
            self._channel_to_pubsub[channel] = pubsub
            if pubsub not in self._pubsub_to_channels:
                self._pubsub_to_channels[pubsub] = set()
            self._pubsub_to_channels[pubsub].add(channel)

    async def unsubscribe(
        self,
        channel: str,
        callback: Optional[Callable[[str, Any], Awaitable[None]]] = None,
    ) -> None:
        """Unsubscribe from a channel.

        Args:
            channel: The Redis channel to unsubscribe from
            callback: Specific callback to remove (if None, removes all)
        """
        async with self._lock:
            # Remove callback from listeners
            if channel in self._listeners:
                if callback:
                    try:
                        self._listeners[channel].remove(callback)
                    except ValueError:
                        pass
                else:
                    self._listeners[channel].clear()

                # If no more listeners, fully unsubscribe
                if not self._listeners[channel]:
                    del self._listeners[channel]

                    # Find the pubsub handling this channel
                    pubsub = self._channel_to_pubsub.get(channel)
                    if pubsub:
                        await pubsub.unsubscribe(channel)
                        logger.info(f"[PUBSUB] Unsubscribed from {channel}")

                        # Clean up mappings
                        del self._channel_to_pubsub[channel]
                        if pubsub in self._pubsub_to_channels:
                            self._pubsub_to_channels[pubsub].discard(channel)

                            # If pubsub has no more channels, consider closing it
                            if not self._pubsub_to_channels[pubsub]:
                                del self._pubsub_to_channels[pubsub]
                                # Keep at least one pubsub connection open
                                if len(self._pubsubs) > 1:
                                    self._pubsubs.remove(pubsub)
                                    await pubsub.close()
                                    logger.info(
                                        "[PUBSUB] Closed unused pubsub connection"
                                    )

    async def _get_or_create_pubsub(self) -> redis.client.PubSub:
        """Get an existing pubsub with capacity or create a new one."""
        # Try to find a pubsub with less than 100 channels
        for pubsub in self._pubsubs:
            channels = self._pubsub_to_channels.get(pubsub, set())
            if len(channels) < 100:  # Arbitrary limit per pubsub
                return pubsub

        # Check if we can create a new pubsub
        if len(self._pubsubs) >= MAX_PUBSUB_CONNECTIONS:
            # Use the one with fewest channels
            return min(
                self._pubsubs, key=lambda p: len(self._pubsub_to_channels.get(p, set()))
            )

        # Create new pubsub
        redis_client = await get_redis()
        pubsub = redis_client.pubsub()
        self._pubsubs.append(pubsub)

        # Start listener task for this pubsub
        task = asyncio.create_task(self._listen_to_pubsub(pubsub))
        self._listener_tasks.append(task)

        logger.info(
            f"[PUBSUB] Created new pubsub connection ({len(self._pubsubs)} total)"
        )
        return pubsub

    async def _listen_to_pubsub(self, pubsub: redis.client.PubSub) -> None:
        """Listen for messages on a pubsub connection."""
        try:
            async for message in pubsub.listen():
                if message["type"] == "message":
                    channel = message["channel"]
                    data = message["data"]

                    # Call all registered callbacks for this channel
                    callbacks = self._listeners.get(channel, [])
                    for callback in callbacks:
                        try:
                            await callback(channel, data)
                        except Exception as e:
                            logger.error(
                                f"[PUBSUB] Error in callback for {channel}: {e}"
                            )

        except asyncio.CancelledError:
            logger.info("[PUBSUB] Listener task cancelled")
            raise
        except redis.ConnectionError as e:
            if "Connection closed by server" in str(e):
                logger.info("[PUBSUB] Redis connection closed during shutdown")
            else:
                logger.error(f"[PUBSUB] Redis connection error: {e}")
        except Exception as e:
            logger.error(f"[PUBSUB] Error in pubsub listener: {e}")

    def get_metrics(self) -> Dict[str, Any]:
        """Get metrics about pubsub usage."""
        return {
            "pubsub_connections": len(self._pubsubs),
            "total_channels": len(self._channel_to_pubsub),
            "total_listeners": sum(
                len(callbacks) for callbacks in self._listeners.values()
            ),
            "channels_per_pubsub": {
                i: len(self._pubsub_to_channels.get(pubsub, set()))
                for i, pubsub in enumerate(self._pubsubs)
            },
        }


# Global instance
pubsub_manager: PubSubManager = PubSubManager()
