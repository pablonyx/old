"""Redis-based distributed lock implementation."""

import asyncio
from contextlib import asynccontextmanager
from typing import AsyncIterator

import redis.asyncio as redis


class RedisLock:
    """
    Redis-based distributed lock using SET NX pattern.

    Usage:
        async with RedisLock(redis_client, "my_lock_key", ttl=5) as acquired:
            if acquired:
                # Do exclusive work
                pass
            else:
                # Lock was held by another process
                pass
    """

    def __init__(
        self,
        redis_client: redis.Redis,
        key: str,
        ttl: int = 5,
        retry_delay: float = 0.1,
        max_retries: int = 0,
    ):
        """
        Initialize a Redis lock.

        Args:
            redis_client: Redis async client instance
            key: Lock key name
            ttl: Time-to-live in seconds (default: 5)
            retry_delay: Delay between retries in seconds (default: 0.1)
            max_retries: Maximum number of retries (default: 0, no retries)
        """
        self.redis = redis_client
        self.key = key
        self.ttl = ttl
        self.retry_delay = retry_delay
        self.max_retries = max_retries
        self._token = "1"  # Simple token value

    async def acquire(self) -> bool:
        """Try to acquire the lock."""
        result = await self.redis.set(
            self.key,
            self._token,
            nx=True,  # Only set if not exists
            ex=self.ttl,  # Expire after TTL seconds
        )
        # redis.set with nx=True returns True if set, False/None if not
        return bool(result)

    async def release(self) -> bool:
        """Release the lock if we hold it."""
        # Use Lua script to ensure atomic check-and-delete
        lua_script = """
        if redis.call("get", KEYS[1]) == ARGV[1] then
            return redis.call("del", KEYS[1])
        else
            return 0
        end
        """
        try:
            # redis.eval returns Union[Awaitable[str], str] but in async context it's Awaitable[str]
            # Cast to int since Lua script returns numeric result (0 or 1)
            result = await self.redis.eval(lua_script, 1, self.key, self._token)  # type: ignore[misc]
            return bool(int(result))
        except Exception:
            # If script fails, try simple delete as fallback
            return bool(await self.redis.delete(self.key))

    @asynccontextmanager
    async def __call__(self) -> AsyncIterator[bool]:
        """Context manager interface."""
        acquired = False
        retries = 0

        # Try to acquire with retries
        while retries <= self.max_retries:
            acquired = await self.acquire()
            if acquired:
                break
            if retries < self.max_retries:
                await asyncio.sleep(self.retry_delay)
            retries += 1

        try:
            yield acquired
        finally:
            if acquired:
                await self.release()


# Convenience function for creating locks
@asynccontextmanager
async def redis_lock(
    redis_client: redis.Redis,
    key: str,
    ttl: int = 5,
    retry_delay: float = 0.1,
    max_retries: int = 0,
) -> AsyncIterator[bool]:
    """
    Create and use a Redis lock as a context manager.

    Example:
        async with redis_lock(redis_client, "warm_pool_lock") as acquired:
            if acquired:
                # Do work
                pass
    """
    lock = RedisLock(redis_client, key, ttl, retry_delay, max_retries)
    async with lock() as acquired:
        yield acquired
