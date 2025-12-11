import asyncio
from typing import Dict, Optional

import redis.asyncio as redis
from redis.asyncio import Redis

from backend.app.core import settings

# Global Redis client instance
_redis_client: Optional[Redis] = None
# Track which event loop the client was created in
_redis_loop_id: Optional[int] = None


async def create_redis_client() -> Redis:
    """
    Create a new Redis client instance for the current event loop.

    This is specifically for Celery tasks and other contexts that need
    a fresh Redis client not bound to any other event loop.

    Returns:
        A new Redis client instance
    """
    # Get max connections from settings or use a higher default for production
    max_connections = getattr(settings, "REDIS_MAX_CONNECTIONS", 100)

    # Create Redis client with proper connection pool settings
    client = redis.from_url(  # type: ignore[no-untyped-call]
        settings.REDIS_URL,
        max_connections=max_connections,
        decode_responses=True,
        socket_connect_timeout=5,
        socket_timeout=5,
        retry_on_timeout=True,
        health_check_interval=30,
    )

    return client


async def get_redis() -> Redis:
    """
    Return a global Redis client with connection pooling.

    Uses a single global client instance with a properly configured
    connection pool to avoid connection exhaustion.

    If called from a different event loop than where the client was created,
    creates a new client for that loop to avoid "Future attached to a different loop" errors.
    """
    global _redis_client, _redis_loop_id

    # Get the current event loop ID
    try:
        current_loop = asyncio.get_running_loop()
        current_loop_id = id(current_loop)
    except RuntimeError:
        # No running loop - this shouldn't happen in async context
        current_loop_id = None

    # Check if we need to create a new client (different loop or no client)
    if _redis_client is None or (current_loop_id and current_loop_id != _redis_loop_id):
        # Get max connections from settings or use a higher default for production
        max_connections = getattr(settings, "REDIS_MAX_CONNECTIONS", 100)

        # Create Redis client with proper connection pool settings
        _redis_client = redis.from_url(  # type: ignore[no-untyped-call]
            settings.REDIS_URL,
            max_connections=max_connections,
            decode_responses=True,
            socket_connect_timeout=5,
            socket_timeout=5,
            retry_on_timeout=True,
            health_check_interval=30,
        )

        # Remember which loop this client belongs to
        _redis_loop_id = current_loop_id

    assert _redis_client is not None  # This is guaranteed by the logic above
    return _redis_client


# Legacy event-loop based clients (to be phased out)
_CLIENTS: Dict[int, Redis] = {}


def get_redis_sync() -> Redis:
    """
    Legacy function for backward compatibility.
    Returns Redis client for current event loop.
    """
    try:
        loop = asyncio.get_running_loop()
        loop_id = id(loop)
    except RuntimeError:
        # No event loop running, create a default client
        loop_id = 0

    if loop_id not in _CLIENTS:
        max_connections = getattr(settings, "REDIS_MAX_CONNECTIONS", 100)
        _CLIENTS[loop_id] = redis.from_url(  # type: ignore[no-untyped-call]
            settings.REDIS_URL,
            max_connections=max_connections,
            decode_responses=True,
        )
    return _CLIENTS[loop_id]


# Note: REDIS module-level variable removed to force proper async usage
# All code should use await get_redis() instead
