#!/usr/bin/env python3
"""
Production debugging script for warm pool issues.
Run this directly on the API server - it will have all env vars set correctly.

Usage:
    docker exec -it keystone-api python scripts/prod_debug_pool.py
"""

import asyncio
import json
import sys
from datetime import datetime

# The API container already has the backend in PYTHONPATH
from backend.app.redis_client import get_redis


async def monitor_pool():
    """Monitor warm pool in real-time with detailed logging."""
    redis = await get_redis()

    print("=== WARM POOL MONITOR (Production) ===")
    print(f"Started at: {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}")
    print("Press Ctrl+C to stop\n")

    # Get initial state
    last_idle = await redis.llen("warm_pool:idle")
    last_inuse = await redis.scard("warm_pool:in_use")

    print(
        f"Initial state: idle={last_idle}, in_use={last_inuse}, total={last_idle + last_inuse}"
    )

    # Show what's in the in-use set
    inuse_members = await redis.smembers("warm_pool:in_use")
    if inuse_members:
        print("\nCurrent in-use runners:")
        for member in inuse_members:
            try:
                data = json.loads(member)
                print(
                    f"  - Session: {data.get('sessionId', 'unknown')}, Warm ID: {data.get('warm_runner_id', 'unknown')}"
                )
            except (json.JSONDecodeError, TypeError):
                print(f"  - Invalid JSON: {member[:50]}...")

    print("\n" + "-" * 60 + "\n")

    while True:
        try:
            await asyncio.sleep(0.5)

            current_idle = await redis.llen("warm_pool:idle")
            current_inuse = await redis.scard("warm_pool:in_use")

            if current_idle != last_idle or current_inuse != last_inuse:
                timestamp = datetime.now().strftime("%H:%M:%S.%f")[:-3]

                print(f"\n🚨 [{timestamp}] POOL CHANGED!")
                print(
                    f"   Idle: {last_idle} → {current_idle} (Δ{current_idle - last_idle})"
                )
                print(
                    f"   In-use: {last_inuse} → {current_inuse} (Δ{current_inuse - last_inuse})"
                )
                print(
                    f"   Total: {last_idle + last_inuse} → {current_idle + current_inuse}"
                )

                # If in-use decreased, show what was removed
                if current_inuse < last_inuse:
                    print("\n   ⚠️  IN-USE SET DECREASED!")
                    print("   Check docker logs for DEBUG_RUNNER entries!")

                    # Get current members
                    current_members = await redis.smembers("warm_pool:in_use")
                    if not current_members:
                        print("   In-use set is now EMPTY!")
                    else:
                        print("   Remaining in-use runners:")
                        for member in current_members:
                            try:
                                data = json.loads(member)
                                print(f"     - {data.get('sessionId', 'unknown')}")
                            except (json.JSONDecodeError, TypeError):
                                pass

                print("-" * 60)

                last_idle = current_idle
                last_inuse = current_inuse

        except KeyboardInterrupt:
            break
        except Exception as e:
            print(f"Error: {e}")
            await asyncio.sleep(1)

    print("\nMonitoring stopped.")


async def show_pool_details():
    """Show detailed pool information."""
    redis = await get_redis()

    print("\n=== DETAILED POOL STATE ===\n")

    # Counts
    idle_count = await redis.llen("warm_pool:idle")
    inuse_count = await redis.scard("warm_pool:in_use")

    print(
        f"Counts: idle={idle_count}, in_use={inuse_count}, total={idle_count + inuse_count}"
    )

    # Show idle runners (first 5)
    print("\nIdle runners (first 5):")
    idle_runners = await redis.lrange("warm_pool:idle", 0, 4)
    for runner in idle_runners:
        try:
            data = json.loads(runner)
            print(
                f"  - {data.get('sessionId', 'unknown')} [{data.get('container_id', 'unknown')[:12]}...]"
            )
        except (json.JSONDecodeError, TypeError):
            print(f"  - Invalid: {runner[:50]}...")

    # Show all in-use runners
    print("\nIn-use runners:")
    inuse_runners = await redis.smembers("warm_pool:in_use")
    if not inuse_runners:
        print("  (none)")
    else:
        for runner in inuse_runners:
            try:
                data = json.loads(runner)
                session_id = data.get("sessionId", "unknown")
                warm_id = data.get("warm_runner_id", "unknown")
                print(f"  - Session: {session_id}, Warm ID: {warm_id}")

                # Check if it has active connections
                has_conn = await redis.exists(f"ws:control:{warm_id}")
                if has_conn:
                    print("    ✓ Has active WebSocket connection")
                else:
                    print("    ✗ No WebSocket connection found!")

            except Exception as e:
                print(f"  - Error parsing: {e}")

    # Check for discrepancies with ecs:pool
    print("\nChecking ecs:pool (new system):")
    ecs_pool = await redis.zrange("ecs:pool", 0, -1, withscores=True)
    ecs_count = len(ecs_pool)
    ecs_leased = sum(1 for item, _ in ecs_pool if json.loads(item).get("leased"))

    print(f"  Total in ecs:pool: {ecs_count}")
    print(f"  Leased in ecs:pool: {ecs_leased}")

    if ecs_count != (idle_count + inuse_count):
        print(
            f"  ⚠️  DISCREPANCY! Legacy total={idle_count + inuse_count}, ECS total={ecs_count}"
        )


async def check_recent_logs():
    """Check recent DEBUG_RUNNER logs from Redis if we're logging there."""
    redis = await get_redis()

    print("\n=== RECENT POOL OPERATIONS ===")
    print("(This only works if we're also logging to Redis)\n")

    # Try to get recent logs from a Redis list (if implemented)
    recent_ops = await redis.lrange("debug:pool_operations", 0, 19)

    if recent_ops:
        for op in reversed(recent_ops):  # Show oldest first
            print(op.decode() if isinstance(op, bytes) else op)
    else:
        print("No recent operations found in Redis.")
        print("Check docker logs instead: docker logs keystone-api | grep DEBUG_RUNNER")


async def main():
    """Main entry point."""
    if len(sys.argv) > 1 and sys.argv[1] == "details":
        await show_pool_details()
    elif len(sys.argv) > 1 and sys.argv[1] == "logs":
        await check_recent_logs()
    else:
        print("Starting real-time monitor...")
        print("(Use 'python scripts/prod_debug_pool.py details' for current state)")
        print("(Use 'python scripts/prod_debug_pool.py logs' for recent operations)\n")
        await monitor_pool()


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        print("\nStopped.")
