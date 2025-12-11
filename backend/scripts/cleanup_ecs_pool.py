#!/usr/bin/env python3
"""Clean up ecs:pool Redis key by removing raw strings and converting to proper JSON format."""

import json

import redis

from backend.app.core import settings


def cleanup_ecs_pool() -> None:
    """Clean up the ecs:pool sorted set by removing raw strings."""
    r = redis.from_url(settings.REDIS_URL, decode_responses=True)  # type: ignore[no-untyped-call]

    print("[CLEANUP] Starting ecs:pool cleanup...")

    # Get all items from ecs:pool
    items = r.zrange("ecs:pool", 0, -1, withscores=True)
    print(f"[CLEANUP] Found {len(items)} items in ecs:pool")

    cleaned = 0
    errors = 0

    for item_data, score in items:
        try:
            # Try to parse as JSON
            json.loads(item_data)
            # If it parses, it's already valid JSON
            continue
        except json.JSONDecodeError:
            # This is a raw string (likely a task ARN)
            print(f"[CLEANUP] Found raw string: {item_data[:50]}...")

            # Remove the raw string
            r.zrem("ecs:pool", item_data)

            # If it looks like a task ARN, convert to proper format
            if item_data.startswith("arn:aws:ecs:"):
                pool_item = {
                    "task_arn": item_data,
                    "devtools_url": "unknown",  # We don't have this info
                    "digest": "unknown",
                    "leased": False,
                    "pooled_at": int(score),
                }

                # Add back as proper JSON
                r.zadd("ecs:pool", {json.dumps(pool_item): score})
                print("[CLEANUP] Converted to JSON format")
                cleaned += 1
            else:
                print(f"[CLEANUP] Removed non-ARN string: {item_data}")
                errors += 1

    # Verify all items are now valid JSON
    items_after = r.zrange("ecs:pool", 0, -1)
    valid_count = 0
    for item_data in items_after:
        try:
            json.loads(item_data)
            valid_count += 1
        except json.JSONDecodeError:
            print(f"[CLEANUP] ERROR: Still have invalid JSON: {item_data[:50]}...")

    print("\n[CLEANUP] Summary:")
    print(f"  - Cleaned {cleaned} raw ARN strings")
    print(f"  - Removed {errors} invalid entries")
    print(f"  - Total valid JSON items: {valid_count}/{len(items_after)}")

    if valid_count == len(items_after):
        print("[CLEANUP] ✅ All items are now valid JSON!")
    else:
        print("[CLEANUP] ❌ Some items are still invalid!")


if __name__ == "__main__":
    cleanup_ecs_pool()
