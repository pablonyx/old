"""Minimal event bus for persisting live generation events to Redis."""
from __future__ import annotations

import json
from typing import Any, Dict, List, Optional, Tuple, cast

import redis
import structlog

from backend.app.db.redis import sync_redis_client

logger = structlog.get_logger(__name__)

# Use centralized Redis client to leverage connection pooling
_r: Optional[redis.Redis] = None


def _get_redis() -> redis.Redis:
    """Get Redis client with proper connection pooling."""
    global _r
    if _r is None:
        _r = sync_redis_client
    return _r


# Configuration
STREAM_TTL_SEC = 60 * 60 * 24  # Keep 24 hours of events
MAX_STREAM_LEN = 1_000  # Cap per-job history


def _key(job_id: str) -> str:
    """Generate Redis key for a job's event stream."""
    return f"testgen:{job_id}"


def publish(job_id: str, payload: Dict[str, Any]) -> None:
    """Publish an event to the job's stream."""
    try:
        r = _get_redis()
        r.xadd(
            _key(job_id),
            {"d": json.dumps(payload)},
            maxlen=MAX_STREAM_LEN,
            approximate=True,
        )
        r.expire(_key(job_id), STREAM_TTL_SEC)
    except Exception as e:
        logger.warning("Failed to publish event", error=str(e), job_id=job_id)


def fetch(job_id: str, after_id: str = "0-0") -> List[Dict[str, Any]]:
    """Fetch events from the job's stream after the given ID."""
    try:
        r = _get_redis()
        entries = cast(
            List[Tuple[str, Dict[str, str]]], r.xrange(_key(job_id), after_id, "+")
        )
        return [{"id": eid, **json.loads(data["d"])} for eid, data in entries]
    except Exception as e:
        logger.error("Failed to fetch events", error=str(e), job_id=job_id)
        return []
