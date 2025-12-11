"""Redis-based suite variable storage service."""
import asyncio
import logging
from typing import Dict

from backend.app.db.redis import sync_redis_client as redis_client

logger = logging.getLogger("suite_variables")


async def set_suite_variable(suite_run_id: str, name: str, value: str) -> None:
    """Store a suite variable in Redis."""
    loop = asyncio.get_running_loop()
    key = f"suite:vars:{suite_run_id}"

    logger.info(
        "[REDIS] Setting suite variable: key='%s', field='%s', value='%s'",
        key,
        name,
        value[:50] + "..." if len(value) > 50 else value,
    )

    # run the blocking call in default executor
    await loop.run_in_executor(None, redis_client.hset, key, name, value)
    await loop.run_in_executor(None, redis_client.expire, key, 86400)

    # Verify it was stored
    try:
        stored_value = await loop.run_in_executor(None, redis_client.hget, key, name)
        logger.info(
            "[REDIS] ✅ Verified suite variable stored: key='%s', field='%s', stored_value='%s'",
            key,
            name,
            stored_value[:50] + "..."
            if stored_value and len(stored_value) > 50
            else stored_value,
        )
    except Exception as e:
        logger.error("[REDIS] ❌ Failed to verify suite variable storage: %s", e)


def get_suite_variables(suite_run_id: str) -> Dict[str, str]:
    """Get all suite variables."""
    key = f"suite:vars:{suite_run_id}"

    logger.info("[REDIS] Getting suite variables: key='%s'", key)

    try:
        result = redis_client.hgetall(key) or {}
        logger.info(
            "[REDIS] Retrieved suite variables: key='%s', count=%d, variables=%s",
            key,
            len(result),
            {k: f"{v[:20]}..." if len(str(v)) > 20 else v for k, v in result.items()},
        )
        return result
    except Exception as e:
        logger.error(
            "[REDIS] ❌ Failed to get suite variables: key='%s', error=%s", key, e
        )
        return {}
