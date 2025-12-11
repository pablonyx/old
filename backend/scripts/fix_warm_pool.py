#!/usr/bin/env python3
"""
Emergency script to fix the warm pool by:
1. Cleaning up all pool-related Redis keys
2. Checking ECS for running warm runners
3. Re-adding them to the pool
"""
import sys
import time
from typing import Any, Dict, List

import boto3
import redis

# Initialize Redis
r = redis.Redis(host="localhost", port=6379, decode_responses=True)

# Initialize ECS client
ecs = boto3.client("ecs", region_name="us-west-1")


def cleanup_redis_pools() -> None:
    """Clean up all pool-related Redis keys"""
    print("🧹 Cleaning up Redis pools...")

    # Clean legacy pool
    r.delete("warm_pool:idle")
    r.delete("warm_pool:in_use")

    # Clean new pool
    r.delete("ecs:pool")
    r.delete("ecs:pool:leased")

    # Clean up any stale heartbeats
    heartbeat_keys = r.keys("runner:heartbeat:*")
    if heartbeat_keys:
        r.delete(*heartbeat_keys)

    print(f"  ✓ Deleted {len(heartbeat_keys)} stale heartbeat keys")


def find_warm_runners_in_ecs() -> List[Dict[str, Any]]:
    """Find all running warm runners in ECS"""
    print("\n🔍 Finding warm runners in ECS...")

    # List all running test-runner tasks
    tasks = ecs.list_tasks(
        cluster="keystone-cluster", family="test-runner", desiredStatus="RUNNING"
    )

    task_arns = tasks.get("taskArns", [])
    print(f"  Found {len(task_arns)} running test-runner tasks")

    if not task_arns:
        return []

    # Describe tasks to get their environment variables
    described_tasks = ecs.describe_tasks(cluster="keystone-cluster", tasks=task_arns)

    warm_runners = []
    for task in described_tasks["tasks"]:
        # Check container overrides for SESSION_ID
        containers = task.get("overrides", {}).get("containerOverrides", [])
        for container in containers:
            env_vars = {e["name"]: e["value"] for e in container.get("environment", [])}
            session_id = env_vars.get("SESSION_ID", "")

            if session_id.startswith("warm-"):
                warm_runners.append(
                    {
                        "session_id": session_id,
                        "task_arn": task["taskArn"],
                        "started_at": task.get("startedAt"),
                        "public_ip": task.get("containers", [{}])[0]
                        .get("networkInterfaces", [{}])[0]
                        .get("privateIpv4Address"),
                    }
                )

    print(f"  ✓ Found {len(warm_runners)} warm runners")
    return warm_runners


def add_runners_to_pool(warm_runners: List[Dict[str, Any]]) -> int:
    """Add warm runners back to the pool"""
    import json

    print("\n📥 Adding runners to pool...")

    added_count = 0
    for runner in warm_runners:
        session_id = runner["session_id"]

        # Add to legacy pool (idle list)
        r.lpush("warm_pool:idle", session_id)

        # Add to new pool (sorted set with timestamp)
        # Create a proper PoolItem JSON object
        pool_item = {
            "task_arn": runner["task_arn"],
            "devtools_url": f"http://{runner.get('public_ip', 'unknown')}:9222",
            "digest": "unknown",  # We don't have this info
            "leased": False,
            "pooled_at": int(time.time()),
        }
        r.zadd("ecs:pool", {json.dumps(pool_item): pool_item["pooled_at"]})

        # Set a fresh heartbeat
        r.setex(f"runner:heartbeat:{session_id}", 90, str(time.time()))

        added_count += 1
        print(f"  ✓ Added {session_id}")

    return added_count


def main() -> int:
    print("🚀 Warm Pool Recovery Script")
    print("=" * 50)

    # Step 1: Clean up
    cleanup_redis_pools()

    # Step 2: Find warm runners
    warm_runners = find_warm_runners_in_ecs()

    if not warm_runners:
        print("\n❌ No warm runners found in ECS!")
        print("   You may need to start new warm runners.")
        return 1

    # Step 3: Add to pool
    add_runners_to_pool(warm_runners)

    # Step 4: Verify
    print("\n✅ Pool Status After Recovery:")
    idle_count = r.llen("warm_pool:idle")
    ecs_pool_count = r.zcard("ecs:pool")
    print(f"  Legacy pool (idle): {idle_count}")
    print(f"  ECS pool: {ecs_pool_count}")

    print("\n✨ Recovery complete!")
    return 0


if __name__ == "__main__":
    sys.exit(main())
