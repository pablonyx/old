"""Synchronous WebSocket manager for use in Celery tasks.

This module provides sync versions of WebSocket manager operations to avoid
event loop conflicts when running in Celery's synchronous task execution model.
"""
import json
import logging
from datetime import datetime
from typing import Any

from backend.app.db.redis import sync_redis_client
from backend.app.shared.ws_types import WSManagerEventMessage

logger = logging.getLogger(__name__)


class DateTimeEncoder(json.JSONEncoder):
    """Custom JSON encoder that handles datetime objects."""

    def default(self, obj: Any) -> Any:
        if isinstance(obj, datetime):
            return obj.isoformat()
        return super().default(obj)


def publish_sync(channel: str, event: WSManagerEventMessage) -> None:
    """Publish an event to a Redis channel using sync Redis client."""
    try:
        sync_redis_client.publish(channel, json.dumps(event, cls=DateTimeEncoder))
    except Exception as e:
        logger.error("Failed to publish to Redis channel %s: %s", channel, e)


# Convenience functions for run-specific channels
def get_run_channel(run_id: str) -> str:
    """Get the Redis channel name for a specific run."""
    return f"run:{run_id}"


def publish_to_run_sync(run_id: str, event: WSManagerEventMessage) -> None:
    """Publish an event to a run's Redis channel using sync Redis client."""
    publish_sync(get_run_channel(run_id), event)
