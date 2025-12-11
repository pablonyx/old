#!/usr/bin/env python3
"""Fix warm pool synchronization issues by reconciling both pool systems."""

import asyncio
import json
import os
import sys

# Add the backend directory to the Python path
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "backend"))

from backend.app.redis_client import get_redis  # noqa: E402


async def fix_warm_pool_sync():
    """Reconcile the warm pool between legacy and new systems."""
    redis = await get_redis()

    print("=== WARM POOL RECONCILIATION ===\n")

    # 1. Get all runners from ecs:pool (new system - source of truth)
    print("1. ANALYZING ECS:POOL (New System)")
    print("-" * 50)

    ecs_runners_by_arn = {}
    pool_items = await redis.zrange("ecs:pool", 0, -1, withscores=True)

    for item_json, _score in pool_items:
        item = json.loads(item_json)
        task_arn = item.get("task_arn", "")
        ecs_runners_by_arn[task_arn] = item

    print(f"Found {len(ecs_runners_by_arn)} unique runners in ecs:pool\n")

    # 2. Get all session metadata to find warm runners
    print("2. FINDING WARM RUNNER SESSIONS")
    print("-" * 50)

    session_keys = await redis.keys("session:warm-*")
    warm_sessions = {}

    for key in session_keys:
        session_id = key.decode().split(":", 1)[1]
        meta_json = await redis.get(key)
        if meta_json:
            meta = json.loads(meta_json)
            task_arn = meta.get("taskArn", "")
            warm_sessions[session_id] = {
                "meta": meta,
                "task_arn": task_arn,
                "container_id": meta.get("container_id", "unknown"),
            }

    print(f"Found {len(warm_sessions)} warm runner sessions\n")

    # 3. Check legacy pool state
    print("3. CHECKING LEGACY POOL STATE")
    print("-" * 50)

    # Get idle runners
    idle_runners = await redis.lrange("warm_pool:idle", 0, -1)
    idle_by_session = {}
    idle_by_arn = {}

    for runner_json in idle_runners:
        runner = json.loads(runner_json)
        session_id = runner.get("sessionId", "")
        task_arn = runner.get("taskArn", "")
        idle_by_session[session_id] = runner
        idle_by_arn[task_arn] = runner

    # Get in-use runners
    in_use_runners = await redis.smembers("warm_pool:in_use")
    in_use_by_session = {}
    in_use_by_arn = {}

    for runner_json in in_use_runners:
        runner = json.loads(runner_json)
        # Note: in-use runners have the consumer session_id, need to check warm_runner_id
        warm_id = runner.get("warm_runner_id", "")
        runner.get("sessionId", "")
        task_arn = runner.get("taskArn", "")
        if warm_id:
            in_use_by_session[warm_id] = runner
        in_use_by_arn[task_arn] = runner

    print(f"Legacy idle: {len(idle_by_session)}")
    print(f"Legacy in-use: {len(in_use_by_session)}")
    print(f"Legacy total: {len(idle_by_session) + len(in_use_by_session)}\n")

    # 4. Find missing runners
    print("4. FINDING MISSING RUNNERS")
    print("-" * 50)

    missing_runners = []

    for session_id, info in warm_sessions.items():
        task_arn = info["task_arn"]

        # Check if this runner is in either idle or in-use
        in_idle = session_id in idle_by_session
        in_use = session_id in in_use_by_session
        in_ecs = task_arn in ecs_runners_by_arn

        if not in_idle and not in_use and in_ecs:
            missing_runners.append(
                {
                    "session_id": session_id,
                    "task_arn": task_arn,
                    "container_id": info["container_id"],
                    "meta": info["meta"],
                }
            )
            print(f"❌ MISSING: {session_id}")
            print(f"   Task ARN: {task_arn[:50]}...")
            print(f"   Container: {info['container_id']}")
            print()

    if not missing_runners:
        print("✅ No missing runners found!\n")
        return

    # 5. Fix the pool
    print(f"\n5. FIXING POOL - Adding {len(missing_runners)} missing runners")
    print("-" * 50)

    fix_pool = input(
        "\nDo you want to add these missing runners back to the idle pool? (y/n): "
    )

    if fix_pool.lower() == "y":
        for runner_info in missing_runners:
            session_id = runner_info["session_id"]
            meta = runner_info["meta"]

            # Ensure sessionId matches the warm runner ID
            meta["sessionId"] = session_id

            # Remove warm_runner_id if present (only used when in-use)
            meta.pop("warm_runner_id", None)

            # Add to idle pool
            await redis.rpush("warm_pool:idle", json.dumps(meta))
            print(f"✅ Added {session_id} back to idle pool")

        # Check final state
        print("\n6. FINAL STATE")
        print("-" * 50)

        idle_count = await redis.llen("warm_pool:idle")
        in_use_count = await redis.scard("warm_pool:in_use")

        print("Legacy pool fixed!")
        print(f"Idle: {idle_count}")
        print(f"In-use: {in_use_count}")
        print(f"Total: {idle_count + in_use_count}")
    else:
        print("\nSkipping fix.")

    print("\n" + "=" * 50 + "\n")


if __name__ == "__main__":
    asyncio.run(fix_warm_pool_sync())
