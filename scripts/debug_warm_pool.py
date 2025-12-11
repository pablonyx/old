#!/usr/bin/env python3
"""Debug script to monitor warm pool state and detect discrepancies."""

import asyncio
import json
import os
import sys

# Add the backend directory to the Python path
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "backend"))

from backend.app.redis_client import get_redis  # noqa: E402


async def analyze_warm_pool():
    """Analyze the warm pool state across both pool systems."""
    redis = await get_redis()

    print("=== WARM POOL ANALYSIS ===\n")

    # 1. Check legacy system (warm_pool:idle and warm_pool:in_use)
    print("1. LEGACY SYSTEM (warm_pool:idle / warm_pool:in_use)")
    print("-" * 50)

    # Get idle runners
    idle_runners = await redis.lrange("warm_pool:idle", 0, -1)
    idle_ids = set()
    print(f"\nIDLE RUNNERS ({len(idle_runners)}):")
    for i, runner_json in enumerate(idle_runners):
        runner = json.loads(runner_json)
        session_id = runner.get("sessionId", "unknown")
        task_arn = runner.get("taskArn", "unknown")[:50] + "..."
        idle_ids.add(session_id)
        print(f"  {i+1}. {session_id} -> {task_arn}")

    # Get in-use runners
    in_use_runners = await redis.smembers("warm_pool:in_use")
    in_use_ids = set()
    print(f"\nIN-USE RUNNERS ({len(in_use_runners)}):")
    for i, runner_json in enumerate(in_use_runners):
        runner = json.loads(runner_json)
        session_id = runner.get("sessionId", "unknown")
        warm_id = runner.get("warm_runner_id", "unknown")
        task_arn = runner.get("taskArn", "unknown")[:50] + "..."
        in_use_ids.add(warm_id)  # Note: in-use stores the warm_runner_id
        print(f"  {i+1}. {session_id} (warm: {warm_id}) -> {task_arn}")

    legacy_total = len(idle_ids) + len(in_use_ids)
    print(
        f"\nLEGACY TOTAL: {legacy_total} ({len(idle_ids)} idle, {len(in_use_ids)} in use)"
    )

    # 2. Check new system (ecs:pool)
    print("\n\n2. NEW SYSTEM (ecs:pool)")
    print("-" * 50)

    pool_items = await redis.zrange("ecs:pool", 0, -1, withscores=True)
    ecs_pool_by_task = {}
    ecs_idle = 0
    ecs_leased = 0

    print(f"\nECS POOL ITEMS ({len(pool_items)}):")
    for i, (item_json, score) in enumerate(pool_items):
        item = json.loads(item_json)
        task_arn = item.get("task_arn", "unknown")
        short_arn = task_arn[:50] + "..."
        is_leased = item.get("leased", False)
        status = "LEASED" if is_leased else "IDLE"

        if is_leased:
            ecs_leased += 1
        else:
            ecs_idle += 1

        # Track duplicates
        if task_arn not in ecs_pool_by_task:
            ecs_pool_by_task[task_arn] = []
        ecs_pool_by_task[task_arn].append((status, score))

        print(f"  {i+1}. {short_arn} - {status} (score: {score})")

    print(f"\nECS POOL TOTAL: {len(pool_items)} ({ecs_idle} idle, {ecs_leased} leased)")

    # 3. Check for duplicates in ecs:pool
    print("\n\n3. DUPLICATE CHECK IN ECS:POOL")
    print("-" * 50)

    has_duplicates = False
    for task_arn, entries in ecs_pool_by_task.items():
        if len(entries) > 1:
            has_duplicates = True
            print(f"\n⚠️  DUPLICATE: {task_arn[:50]}...")
            for status, score in entries:
                print(f"     - {status} (score: {score})")

    if not has_duplicates:
        print("\n✅ No duplicates found in ecs:pool")

    # 4. Compare systems
    print("\n\n4. SYSTEM COMPARISON")
    print("-" * 50)

    discrepancy = abs(legacy_total - len(pool_items))
    if discrepancy > 0:
        print(f"\n⚠️  DISCREPANCY DETECTED: {discrepancy} runners")
        print(f"   Legacy system: {legacy_total} total")
        print(f"   New system: {len(pool_items)} total")
    else:
        print("\n✅ Systems are in sync")

    # 5. Check for zombie runners (in neither idle nor in-use)
    print("\n\n5. ZOMBIE RUNNER CHECK")
    print("-" * 50)

    # Get all session keys
    session_keys = await redis.keys("session:*")
    all_session_ids = set()
    for key in session_keys:
        session_id = key.decode().split(":", 1)[1]
        all_session_ids.add(session_id)

    # Find zombies (sessions that exist but aren't in any pool)
    known_ids = idle_ids | in_use_ids
    zombie_ids = all_session_ids - known_ids

    if zombie_ids:
        print(f"\n⚠️  FOUND {len(zombie_ids)} ZOMBIE SESSIONS:")
        for zombie_id in zombie_ids:
            meta = await redis.get(f"session:{zombie_id}")
            if meta:
                meta_dict = json.loads(meta)
                print(
                    f"   - {zombie_id} (container: {meta_dict.get('container_id', 'unknown')})"
                )
    else:
        print("\n✅ No zombie sessions found")

    print("\n" + "=" * 50 + "\n")


if __name__ == "__main__":
    asyncio.run(analyze_warm_pool())
