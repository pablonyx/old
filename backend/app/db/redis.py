"""Redis client for Keystone."""
import json
from datetime import datetime
from typing import Any, Dict, List, Optional, TypeVar, cast

import redis

from backend.app.core import settings

T = TypeVar("T")
DRAFT_EXPIRY = 60 * 60 * 24 * 7  # 7 days in seconds


# Custom JSON encoder to handle datetime objects
class DateTimeEncoder(json.JSONEncoder):
    def default(self, obj: Any) -> Any:
        if isinstance(obj, datetime):
            return obj.isoformat()
        return super().default(obj)


# Function to serialize objects to JSON with datetime support
def json_serialize(obj: Any) -> str:
    return json.dumps(obj, cls=DateTimeEncoder)


# Create a synchronous Redis client for draft management
# This avoids event loop issues when called from sync endpoints
sync_redis_client = redis.from_url(  # type: ignore[no-untyped-call]
    settings.REDIS_URL,
    decode_responses=True,  # str in / str out
    max_connections=getattr(settings, "REDIS_MAX_CONNECTIONS", 100),
)


def test_connection() -> bool:
    """Test the Redis connection."""
    try:
        result = sync_redis_client.ping()
        return bool(result)
    except redis.exceptions.ConnectionError:
        return False


def draft_key(org_id: int, user_id: int, test_slug: str) -> str:
    """Generate a Redis key for a test draft."""
    return f"test:draft:{org_id}:{user_id}:{test_slug}"


def step_draft_key(org_id: int, user_id: int, test_slug: str) -> str:
    """Generate a Redis key for step drafts of a test."""
    return f"test:steps:{org_id}:{user_id}:{test_slug}"


def get_test_draft(
    org_id: int, user_id: int, test_slug: str
) -> Optional[Dict[str, Any]]:
    """Get a test draft from Redis."""
    key = draft_key(org_id, user_id, test_slug)
    data = sync_redis_client.get(key)
    if data:
        try:
            return cast(Dict[str, Any], json.loads(data))
        except json.JSONDecodeError:
            return None
    return None


def set_test_draft(
    org_id: int, user_id: int, test_slug: str, data: Dict[str, Any]
) -> bool:
    """Set a test draft in Redis."""
    key = draft_key(org_id, user_id, test_slug)
    result = sync_redis_client.setex(key, DRAFT_EXPIRY, json_serialize(data))
    return bool(result)


def delete_test_draft(org_id: int, user_id: int, test_slug: str) -> bool:
    """Delete a test draft from Redis."""
    key = draft_key(org_id, user_id, test_slug)
    result = sync_redis_client.delete(key)
    return bool(result > 0)


def set_step_drafts(
    org_id: int, user_id: int, test_slug: str, step_data: List[Dict[str, Any]]
) -> bool:
    """Set all step drafts for a test."""
    import logging

    logger = logging.getLogger(__name__)

    key = step_draft_key(org_id, user_id, test_slug)

    # Log what we're saving
    logger.info(f"[Redis SET_STEP_DRAFTS] Saving {len(step_data)} steps to key: {key}")
    for i, step in enumerate(step_data):
        step_id = step.get("payload", {}).get("id", "unknown")
        step_order = step.get("payload", {}).get("order", "unknown")
        step_type = step.get("type", "unknown")
        logger.info(
            f"  Saving step {i}: id={step_id}, order={step_order}, type={step_type}"
        )

    result = sync_redis_client.set(key, json_serialize(step_data))
    sync_redis_client.expire(key, DRAFT_EXPIRY)  # Ensure expiry is set
    return bool(result)


def get_step_drafts(org_id: int, user_id: int, test_slug: str) -> List[Dict[str, Any]]:
    """Get all step drafts for a test."""

    key = step_draft_key(org_id, user_id, test_slug)

    data = sync_redis_client.get(key)
    if data:
        try:
            drafts = cast(List[Dict[str, Any]], json.loads(data))

            # Sort drafts by order field before returning
            sorted_drafts = sorted(
                drafts, key=lambda d: d.get("payload", {}).get("order", float("inf"))
            )

            return sorted_drafts
        except json.JSONDecodeError:
            return []

    return []


def clear_step_drafts(org_id: int, user_id: int, test_slug: str) -> None:
    """Clear any existing step drafts for a test."""
    key = step_draft_key(org_id, user_id, test_slug)
    sync_redis_client.delete(key)


def add_step_draft(
    org_id: int, user_id: int, test_slug: str, step_data: Dict[str, Any]
) -> bool:
    """Add a step draft to a test."""
    # clear_step_drafts(org_id, user_id, test_slug)
    step_draft_key(org_id, user_id, test_slug)

    # Get existing steps
    current_steps = get_step_drafts(org_id, user_id, test_slug)

    # Add the new step
    current_steps.append(step_data)

    # Save the updated list
    return set_step_drafts(org_id, user_id, test_slug, current_steps)


def delete_step_drafts(org_id: int, user_id: int, test_slug: str) -> bool:
    """Delete all step drafts for a test."""
    key = step_draft_key(org_id, user_id, test_slug)
    result = sync_redis_client.delete(key)
    return bool(result > 0)


def update_step_draft(
    org_id: int, user_id: int, test_slug: str, index: int, step_data: Dict[str, Any]
) -> bool:
    """Update a step draft at a specific index."""
    import logging

    logger = logging.getLogger(__name__)

    logger.info(
        f"[Redis] update_step_draft called: org_id={org_id}, user_id={user_id}, test_slug={test_slug}, index={index}"
    )
    logger.info(f"[Redis] New step_data: {step_data}")

    # Get existing steps
    current_steps = get_step_drafts(org_id, user_id, test_slug)
    logger.info(f"[Redis] Current steps count: {len(current_steps)}")

    # Check if the index exists
    if index >= len(current_steps):
        logger.error(
            f"[Redis] Index {index} out of range for {len(current_steps)} steps"
        )
        return False

    # Log current step at index
    logger.info(f"[Redis] Current step at index {index}: {current_steps[index]}")

    # Update the step
    current_steps[index] = step_data
    logger.info(f"[Redis] Updated step at index {index} with new data")

    # Log step orders BEFORE sorting
    logger.info("[Redis] BEFORE sorting - step orders:")
    for i, step in enumerate(current_steps):
        step_id = step.get("payload", {}).get("id", "unknown")
        step_order = step.get("payload", {}).get("order", "unknown")
        step_type = step.get("type", "unknown")
        logger.info(
            f"  Position {i}: id={step_id}, order={step_order}, type={step_type}"
        )

    # Sort steps by order after update to maintain proper ordering
    current_steps.sort(key=lambda s: s.get("payload", {}).get("order", float("inf")))
    logger.info("[Redis] Sorted steps by order field")

    # Log step orders AFTER sorting
    logger.info("[Redis] AFTER sorting - step orders:")
    for i, step in enumerate(current_steps):
        step_id = step.get("payload", {}).get("id", "unknown")
        step_order = step.get("payload", {}).get("order", "unknown")
        step_type = step.get("type", "unknown")
        logger.info(
            f"  Position {i}: id={step_id}, order={step_order}, type={step_type}"
        )

    # Save the updated list
    success = set_step_drafts(org_id, user_id, test_slug, current_steps)
    logger.info(f"[Redis] Save result: {success}")

    # Log all steps with their orders after update
    for i, step in enumerate(current_steps):
        step_id = step.get("payload", {}).get("id", "No ID")
        step_order = step.get("payload", {}).get("order", "No order")
        logger.info(f"[Redis] Step {i}: id={step_id}, order={step_order}")

    return success


def clear_all_drafts(org_id: int, user_id: int, test_slug: str) -> bool:
    """Clear all drafts for a test."""
    keys = [
        draft_key(org_id, user_id, test_slug),
        step_draft_key(org_id, user_id, test_slug),
    ]
    result = sync_redis_client.delete(*keys)
    return bool(result > 0)


redis_client = sync_redis_client
