#!/usr/bin/env python3
"""Monitor the warm_pool:in_use set size in real-time to catch when it's cleared."""

import asyncio
import json
import os
import sys
from datetime import datetime

# Add the backend directory to the Python path
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "backend"))

from backend.app.redis_client import get_redis  # noqa: E402


async def monitor_inuse_set():
    """Monitor the warm_pool:in_use set for sudden changes."""
    redis = await get_redis()

    print("=== WARM POOL IN-USE SET MONITOR ===")
    print("Watching for changes to warm_pool:in_use")
    print("Will alert on any decrease in size")
    print("Press Ctrl+C to stop\n")

    last_size = await redis.scard("warm_pool:in_use")
    last_members = set()

    # Get initial members
    initial_members = await redis.smembers("warm_pool:in_use")
    for member in initial_members:
        try:
            data = json.loads(member)
            session_id = data.get("sessionId", "unknown")
            last_members.add(session_id)
        except (json.JSONDecodeError, AttributeError):
            pass

    print(f"[{datetime.now().strftime('%H:%M:%S')}] Initial size: {last_size}")
    print(
        f"[{datetime.now().strftime('%H:%M:%S')}] Initial members: {list(last_members)}"
    )
    print("-" * 80)

    check_count = 0

    while True:
        try:
            # Check every 100ms for changes
            current_size = await redis.scard("warm_pool:in_use")
            current_members_raw = await redis.smembers("warm_pool:in_use")
            current_members = set()

            for member in current_members_raw:
                try:
                    data = json.loads(member)
                    session_id = data.get("sessionId", "unknown")
                    current_members.add(session_id)
                except (json.JSONDecodeError, AttributeError):
                    pass

            if current_size != last_size:
                timestamp = datetime.now().strftime("%H:%M:%S.%f")[:-3]

                if current_size < last_size:
                    print(f"\n🚨 [{timestamp}] IN-USE SET DECREASED!")
                    print(
                        f"   Size: {last_size} → {current_size} (lost {last_size - current_size})"
                    )

                    # Find what was removed
                    removed = last_members - current_members
                    if removed:
                        print(f"   Removed sessions: {list(removed)}")

                    # Find what was added
                    added = current_members - last_members
                    if added:
                        print(f"   Added sessions: {list(added)}")

                    print(f"   Current members: {list(current_members)}")
                    print("   ⚠️  CHECK LOGS FOR 'DEBUG_RUNNER' ENTRIES!")
                    print("-" * 80)

                elif current_size > last_size:
                    print(f"[{timestamp}] Size increased: {last_size} → {current_size}")
                    added = current_members - last_members
                    if added:
                        print(f"   Added: {list(added)}")

                last_size = current_size
                last_members = current_members

            # Every 10 seconds, show we're still monitoring
            check_count += 1
            if check_count % 100 == 0:  # 100 * 100ms = 10 seconds
                timestamp = datetime.now().strftime("%H:%M:%S")
                print(f"[{timestamp}] Still monitoring... size={current_size}")

            await asyncio.sleep(0.1)  # Check every 100ms

        except Exception as e:
            print(f"[ERROR] Monitor error: {e}")
            await asyncio.sleep(1)


if __name__ == "__main__":
    print("Starting in-use set monitor...")
    print("This will alert immediately when the set size decreases")
    print()

    try:
        asyncio.run(monitor_inuse_set())
    except KeyboardInterrupt:
        print("\n\nMonitoring stopped.")
