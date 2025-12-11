#!/usr/bin/env python3
"""Fix warm pool by cleaning up dead runners and ensuring mappings are correct."""

import json

import redis

# Connect to Redis
r = redis.Redis(host="localhost", port=6379, decode_responses=True)


def cleanup_dead_warm_runners():
    """Clean up warm runners that are no longer connected."""
    print("=== CLEANING UP DEAD WARM RUNNERS ===\n")

    # Get all warm runners in use
    in_use_runners = r.smembers("warm_pool:in_use")
    for runner_json in in_use_runners:
        runner = json.loads(runner_json)
        session_id = runner.get("sessionId", "unknown")

        # Check if this warm runner has a heartbeat
        heartbeat_key = f"runner:heartbeat:{session_id}"
        if not r.exists(heartbeat_key):
            print(f"Removing dead in-use runner: {session_id}")
            r.srem("warm_pool:in_use", runner_json)

    # Clean up orphaned mappings
    mapping_keys = r.keys("session_mapping:warm-*")
    for key in mapping_keys:
        warm_id = key.replace("session_mapping:", "")
        real_id = r.get(key)

        # Check if the warm runner is still connected
        heartbeat_key = f"runner:heartbeat:{warm_id}"
        if not r.exists(heartbeat_key):
            print(f"Removing orphaned mapping: {warm_id} -> {real_id}")
            r.delete(key)

            # Clean up reverse mapping
            if real_id:
                reverse_key = f"session_mapping_reverse:{real_id}"
                r.srem(reverse_key, warm_id)

    # Clean up control connections for non-existent warm runners
    registry_keys = r.keys("ws:registry:warm-*:control")
    for key in registry_keys:
        warm_id = key.split(":")[2]
        heartbeat_key = f"runner:heartbeat:{warm_id}"
        if not r.exists(heartbeat_key):
            print(f"Removing orphaned control connection: {warm_id}")
            r.delete(key)

    print("\n=== CLEANUP COMPLETE ===")


def verify_warm_pool_health():
    """Verify the health of the warm pool."""
    print("\n=== WARM POOL HEALTH CHECK ===\n")

    # Check idle runners
    idle_runners = r.lrange("warm_pool:idle", 0, -1)
    healthy_idle = 0
    for runner_json in idle_runners:
        runner = json.loads(runner_json)
        session_id = runner.get("sessionId", "unknown")
        heartbeat_key = f"runner:heartbeat:{session_id}"
        if r.exists(heartbeat_key):
            healthy_idle += 1
        else:
            print(f"Unhealthy idle runner: {session_id}")

    print(f"Healthy idle runners: {healthy_idle}/{len(idle_runners)}")

    # Check connected warm runners
    heartbeat_keys = r.keys("runner:heartbeat:warm-*")
    print(f"Connected warm runners: {len(heartbeat_keys)}")
    for key in heartbeat_keys[:5]:  # Show first 5
        session_id = key.replace("runner:heartbeat:", "")
        ttl = r.ttl(key)
        print(f"  {session_id} - TTL: {ttl}s")


if __name__ == "__main__":
    cleanup_dead_warm_runners()
    verify_warm_pool_health()
