import asyncio
import json
import logging
from datetime import datetime
from typing import Any, AsyncGenerator

import redis.asyncio as redis

from backend.app.core.config import settings
from backend.app.shared.ws_types import WSManagerEventMessage

logger = logging.getLogger(__name__)


class DateTimeEncoder(json.JSONEncoder):
    """Custom JSON encoder that handles datetime objects."""

    def default(self, obj: Any) -> Any:
        if isinstance(obj, datetime):
            return obj.isoformat()
        return super().default(obj)


async def publish(channel: str, event: WSManagerEventMessage) -> None:
    """Publish an event to a Redis channel."""
    try:
        # Create Redis client in the current event loop context
        redis_client = redis.from_url(  # type: ignore[no-untyped-call]
            settings.REDIS_URL, encoding="utf-8", decode_responses=True
        )
        try:
            await redis_client.publish(channel, json.dumps(event, cls=DateTimeEncoder))
        finally:
            await redis_client.aclose()
    except Exception as e:
        logger.error("Failed to publish to Redis channel %s: %s", channel, e)


async def subscribe(channel: str) -> AsyncGenerator[WSManagerEventMessage, None]:
    """Subscribe to a Redis channel and yield events."""
    # Create Redis client in the current event loop context
    redis_client = redis.from_url(  # type: ignore[no-untyped-call]
        settings.REDIS_URL, encoding="utf-8", decode_responses=True
    )
    pubsub = redis_client.pubsub()
    await pubsub.subscribe(channel)

    try:
        # Skip subscription confirmation message
        await pubsub.get_message(ignore_subscribe_messages=True)

        while True:
            message = await pubsub.get_message(
                ignore_subscribe_messages=True, timeout=1.0
            )
            if message is not None and message["type"] == "message":
                try:
                    yield json.loads(message["data"])
                except json.JSONDecodeError:
                    logger.error(f"Invalid JSON in Redis message: {message['data']}")

            # Small sleep to prevent CPU spinning
            await asyncio.sleep(0.01)
    finally:
        await pubsub.unsubscribe(channel)
        await pubsub.aclose()
        await redis_client.aclose()


# Convenience functions for run-specific channels
def get_run_channel(run_id: str) -> str:
    """Get the Redis channel name for a specific run."""
    return f"run:{run_id}"


async def publish_to_run(run_id: str, event: WSManagerEventMessage) -> None:
    """Publish an event to a run's Redis channel."""
    await publish(get_run_channel(run_id), event)


async def subscribe_to_run(run_id: str) -> AsyncGenerator[WSManagerEventMessage, None]:
    """Subscribe to a run's Redis channel and yield events."""
    async for event in subscribe(get_run_channel(run_id)):
        yield event
