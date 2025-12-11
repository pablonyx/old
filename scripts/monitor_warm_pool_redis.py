#!/usr/bin/env python3
"""Real-time Redis monitoring for warm pool operations."""

import asyncio
import json
import os
import sys
from datetime import datetime

# Add the backend directory to the Python path
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "backend"))

from backend.app.redis_client import get_redis  # noqa: E402


async def monitor_warm_pool():
    """Monitor Redis operations on warm pool keys in real-time."""
    redis = await get_redis()

    print("=== WARM POOL REDIS MONITOR ===")
    print("Monitoring keys: warm_pool:idle, warm_pool:in_use")
    print("Press Ctrl+C to stop\n")

    # Get initial state
    idle_count = await redis.llen("warm_pool:idle")
    in_use_count = await redis.scard("warm_pool:in_use")
    print(
        f"[{datetime.now().strftime('%H:%M:%S')}] Initial state: idle={idle_count}, in_use={in_use_count}"
    )
    print("-" * 80)

    # Create a separate connection for monitoring
    monitor_redis = await get_redis()

    # Subscribe to keyspace notifications
    # Note: Redis must have notify-keyspace-events configured with at least "Ks"
    pubsub = monitor_redis.pubsub()

    # Monitor specific keys
    await pubsub.subscribe(
        "__keyspace@0__:warm_pool:idle",
        "__keyspace@0__:warm_pool:in_use",
    )

    print("Monitoring Redis keyspace events...")
    print("Note: Requires Redis config: notify-keyspace-events Kls")
    print("-" * 80)

    # Also poll periodically to catch changes
    last_idle = idle_count
    last_in_use = in_use_count

    async def poll_changes():
        nonlocal last_idle, last_in_use
        while True:
            try:
                current_idle = await redis.llen("warm_pool:idle")
                current_in_use = await redis.scard("warm_pool:in_use")

                if current_idle != last_idle or current_in_use != last_in_use:
                    timestamp = datetime.now().strftime("%H:%M:%S.%f")[:-3]

                    # Detect what changed
                    idle_change = current_idle - last_idle
                    in_use_change = current_in_use - last_in_use

                    change_desc = []
                    if idle_change > 0:
                        change_desc.append(f"idle +{idle_change}")
                    elif idle_change < 0:
                        change_desc.append(f"idle {idle_change}")

                    if in_use_change > 0:
                        change_desc.append(f"in_use +{in_use_change}")
                    elif in_use_change < 0:
                        change_desc.append(f"in_use {in_use_change}")

                    print(f"[{timestamp}] CHANGE: {', '.join(change_desc)}")
                    print(
                        f"[{timestamp}] STATE: idle={current_idle}, in_use={current_in_use}, total={current_idle + current_in_use}"
                    )

                    # Try to get details about what's in the sets
                    if current_in_use > 0:
                        in_use_sample = await redis.smembers("warm_pool:in_use")
                        sessions = []
                        for item in list(in_use_sample)[:3]:  # Show first 3
                            try:
                                data = json.loads(item)
                                sessions.append(data.get("sessionId", "unknown"))
                            except (json.JSONDecodeError, AttributeError):
                                sessions.append("invalid")
                        print(f"[{timestamp}] IN_USE: {sessions}")

                    print("-" * 80)

                    last_idle = current_idle
                    last_in_use = current_in_use

                await asyncio.sleep(0.5)  # Poll every 500ms

            except Exception as e:
                print(f"[ERROR] Poll error: {e}")
                await asyncio.sleep(1)

    # Start polling task
    poll_task = asyncio.create_task(poll_changes())

    try:
        # Also listen for keyspace events if available
        async for message in pubsub.listen():
            if message["type"] == "message":
                timestamp = datetime.now().strftime("%H:%M:%S.%f")[:-3]
                key = message["channel"].decode().split(":")[-1]
                operation = message["data"].decode()
                print(f"[{timestamp}] KEYSPACE: {key} -> {operation}")

    except KeyboardInterrupt:
        print("\n\nMonitoring stopped.")
    finally:
        poll_task.cancel()
        await pubsub.unsubscribe()
        await pubsub.close()


if __name__ == "__main__":
    print("Starting warm pool Redis monitor...")
    print("This will show all changes to warm_pool:idle and warm_pool:in_use")
    print()

    try:
        asyncio.run(monitor_warm_pool())
    except KeyboardInterrupt:
        print("\nShutdown complete.")
