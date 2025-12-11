"""Centralized warm pool service.

Single-process implementation that standardizes how warm runners are added,
leased, released, and retired using legacy Redis keys:

- warm_pool:idle (LIST) contains JSON-encoded runner metadata entries
- warm_pool:in_use (SET) contains the same JSON-encoded entries while leased

This service enforces a consistent JSON schema for entries and provides
idempotent operations. It intentionally keeps legacy key names to avoid
touching many call sites at once, while centralizing mutations here.
"""

from __future__ import annotations

import json
import time
from typing import Any, Dict, Optional, cast

from redis.asyncio import Redis

from backend.app.core.category_logger import LogCategory, get_logger
from backend.app.redis_client import get_redis

logger = get_logger(__name__)


WARM_IDLE_KEY = "warm_pool:idle"  # LIST of JSON strings
WARM_INUSE_KEY = "warm_pool:in_use"  # SET of JSON strings
PENDING_SET_KEY = "warm_pool:pending"  # SET of JSON strings


def _make_meta(
    session_id: str,
    task_arn: str,
    devtools_url: str,
    digest: str = "unknown",
    pooled_at: Optional[int] = None,
    leased: bool = False,
) -> Dict[str, Any]:
    return {
        "sessionId": session_id,
        "taskArn": task_arn,
        "devToolsUrl": devtools_url,
        "digest": digest or "unknown",
        "pooled_at": int(pooled_at or time.time()),
        "leased": bool(leased),
    }


async def _find_in_set_by(
    redis: Redis,
    key: str,
    *,
    session_id: Optional[str] = None,
    task_arn: Optional[str] = None,
) -> Optional[str]:
    """Find exact JSON member in a SET by matching fields.

    Returns the exact JSON string to enable SREM with exact member semantics.
    """
    members = await redis.smembers(key)
    for member in members:
        try:
            data = json.loads(member)
            if session_id and data.get("sessionId") == session_id:
                return cast(str, member)
            if task_arn and data.get("taskArn") == task_arn:
                return cast(str, member)
        except Exception:
            continue
    return None


async def _exists_in_list(redis: Redis, key: str, session_id: str) -> bool:
    """Check if a LIST contains an entry with sessionId == session_id."""
    items = await redis.lrange(key, 0, -1)
    for item in items:
        try:
            data = json.loads(item)
            if data.get("sessionId") == session_id:
                return True
        except Exception:
            # Non-JSON entries are ignored for safety
            continue
    return False


async def on_control_ws_connected(
    session_id: str,
    task_arn: str,
    devtools_url: str,
    *,
    digest: str = "unknown",
) -> None:
    """Register a newly connected warm runner into the idle pool.

    Idempotent: does nothing if the session is already present in idle or in-use.
    Also removes the session from the pending set if present.
    """
    redis = await get_redis()

    # Skip if already present in idle or in_use
    in_idle = await _exists_in_list(redis, WARM_IDLE_KEY, session_id)
    in_use_member = await _find_in_set_by(redis, WARM_INUSE_KEY, session_id=session_id)
    if in_idle or in_use_member:
        logger.info(
            "Warm runner already registered in pool",
            category=LogCategory.WARM_POOL,
            session_id=session_id,
            in_idle=in_idle,
            in_use=bool(in_use_member),
        )
        return

    meta = _make_meta(session_id, task_arn, devtools_url, digest=digest, leased=False)
    await redis.rpush(WARM_IDLE_KEY, json.dumps(meta))
    await redis.expire(WARM_IDLE_KEY, 12 * 60 * 60)  # refresh TTL

    # Remove from pending set if present
    try:
        pending = await redis.smembers(PENDING_SET_KEY)
        for member in pending:
            try:
                data = json.loads(member)
                if (
                    data.get("session_id") == session_id
                    or data.get("sessionId") == session_id
                ):
                    await redis.srem(PENDING_SET_KEY, member)
                    break
            except Exception:
                continue
    except Exception:
        pass

    logger.info(
        "Warm runner added to idle pool",
        category=LogCategory.WARM_POOL,
        session_id=session_id,
        task_arn=task_arn,
    )


async def lease() -> Optional[Dict[str, Any]]:
    """Lease one runner: move from idle → in_use, return parsed meta.

    Single-process assumption: we perform operations sequentially.
    """
    redis = await get_redis()
    item = await redis.lpop(WARM_IDLE_KEY)
    if not item:
        return None
    try:
        meta: Dict[str, Any] = json.loads(item)
    except Exception:
        # Malformed entry; skip leasing
        return None

    await redis.sadd(WARM_INUSE_KEY, item)
    await redis.expire(WARM_INUSE_KEY, 12 * 60 * 60)

    logger.info(
        "Leased warm runner",
        category=LogCategory.WARM_POOL,
        session_id=meta.get("sessionId", "unknown"),
        task_arn=meta.get("taskArn", "unknown"),
    )
    return meta


async def release_by_warm_id(session_id: str) -> bool:
    """Release a runner back to idle by warm session id.

    Finds the exact in-use JSON member, removes it, and pushes back to idle.
    """
    redis = await get_redis()
    member = await _find_in_set_by(redis, WARM_INUSE_KEY, session_id=session_id)
    if not member:
        # Already released or not found
        return False

    removed = await redis.srem(WARM_INUSE_KEY, member)
    if removed:
        await redis.rpush(WARM_IDLE_KEY, member)
        logger.info(
            "Released warm runner back to idle",
            category=LogCategory.WARM_POOL,
            session_id=session_id,
        )
        return True
    return False


async def release_by_task_arn(task_arn: str) -> bool:
    """Release a runner back to idle by task ARN (helper for callers that only know ARN)."""
    redis = await get_redis()
    member = await _find_in_set_by(redis, WARM_INUSE_KEY, task_arn=task_arn)
    if not member:
        return False
    try:
        data = json.loads(member)
        session_id = data.get("sessionId", "unknown")
    except Exception:
        session_id = "unknown"
    removed = await redis.srem(WARM_INUSE_KEY, member)
    if removed:
        await redis.rpush(WARM_IDLE_KEY, member)
        logger.info(
            "Released warm runner back to idle (by ARN)",
            category=LogCategory.WARM_POOL,
            task_arn=task_arn,
            session_id=session_id,
        )
        return True
    return False


async def retire_by_task_arn(task_arn: str) -> bool:
    """Remove any pool entries (idle or in_use) that match a given task ARN."""
    redis = await get_redis()

    removed_any = False

    # Remove from idle list
    items = await redis.lrange(WARM_IDLE_KEY, 0, -1)
    for item in items:
        try:
            data = json.loads(item)
            if data.get("taskArn") == task_arn:
                await redis.lrem(WARM_IDLE_KEY, 0, item)
                removed_any = True
        except Exception:
            continue

    # Remove from in_use set
    member = await _find_in_set_by(redis, WARM_INUSE_KEY, task_arn=task_arn)
    if member:
        await redis.srem(WARM_INUSE_KEY, member)
        removed_any = True

    if removed_any:
        logger.info(
            "Retired entries by task ARN",
            category=LogCategory.WARM_POOL,
            task_arn=task_arn,
        )
    return removed_any


async def list_idle_meta() -> list[Dict[str, Any]]:
    """Return parsed metadata for all idle entries."""
    redis = await get_redis()
    items = await redis.lrange(WARM_IDLE_KEY, 0, -1)
    result: list[Dict[str, Any]] = []
    for item in items:
        try:
            result.append(json.loads(item))
        except Exception:
            continue
    return result


async def list_in_use_meta() -> list[Dict[str, Any]]:
    """Return parsed metadata for all in_use entries."""
    redis = await get_redis()
    members = await redis.smembers(WARM_INUSE_KEY)
    result: list[Dict[str, Any]] = []
    for member in members:
        try:
            result.append(json.loads(member))
        except Exception:
            continue
    return result


async def attach_to_run(warm_id: str, real_id: str) -> None:
    """Register warm→real session mapping for routing."""
    from backend.app.features.worker.ws_router import router

    await router.register_session_mapping(warm_id, real_id)
    logger.info(
        "Registered session mapping",
        category=LogCategory.WARM_POOL,
        warm_session_id=warm_id,
        session_id=real_id,
    )


async def retire(warm_id: str) -> None:
    """Remove a runner from the pool entirely (caller is responsible for stopping ECS task)."""
    redis = await get_redis()

    # Remove from idle list if present
    items = await redis.lrange(WARM_IDLE_KEY, 0, -1)
    for item in items:
        try:
            data = json.loads(item)
            if data.get("sessionId") == warm_id:
                await redis.lrem(WARM_IDLE_KEY, 0, item)
                break
        except Exception:
            continue

    # Remove from in_use set if present
    member = await _find_in_set_by(redis, WARM_INUSE_KEY, session_id=warm_id)
    if member:
        await redis.srem(WARM_INUSE_KEY, member)

    logger.info(
        "Retired warm runner from pool",
        category=LogCategory.WARM_POOL,
        session_id=warm_id,
    )
