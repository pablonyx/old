#!/usr/bin/env python3
"""
Debug warm pool Studio integration issues.
This script helps diagnose why frames aren't showing in Studio.
"""

import json
import sys

import redis

# Connect to Redis
r = redis.Redis(decode_responses=True)


def check_warm_pool_status():
    """Check the current warm pool status."""
    print("=== WARM POOL STATUS ===")
    idle_count = r.llen("warm_pool:idle")
    in_use_count = r.scard("warm_pool:in_use")

    print(f"Idle runners: {idle_count}")
    print(f"In-use runners: {in_use_count}")

    # Show idle runners
    if idle_count > 0:
        print("\nIdle runners:")
        idle_runners = r.lrange("warm_pool:idle", 0, -1)
        for runner_json in idle_runners[:3]:  # Show first 3
            runner = json.loads(runner_json)
            print(f"  - {runner.get('sessionId', 'unknown')}")

    # Show in-use runners
    if in_use_count > 0:
        print("\nIn-use runners:")
        in_use_runners = r.smembers("warm_pool:in_use")
        for runner_json in list(in_use_runners)[:3]:  # Show first 3
            runner = json.loads(runner_json)
            print(f"  - {runner.get('sessionId', 'unknown')}")

    print()


def check_session_mappings():
    """Check all session mappings."""
    print("=== SESSION MAPPINGS ===")
    mappings = r.keys("session_mapping:*")

    # Filter out reverse mappings
    forward_mappings = [
        m for m in mappings if not m.startswith("session_mapping_reverse:")
    ]

    if not forward_mappings:
        print("No session mappings found")
    else:
        print(f"Found {len(forward_mappings)} mappings:")
        for mapping_key in forward_mappings[:10]:  # Show first 10
            mapped_to = r.get(mapping_key)
            original_id = mapping_key.replace("session_mapping:", "")
            print(f"  {original_id} -> {mapped_to}")

            # Check if it's a warm pool mapping
            if original_id.startswith("warm-"):
                print("    ^ This is a warm pool runner mapped to real session")

                # Check if runner is connected
                heartbeat_key = f"runner:heartbeat:{original_id}"
                if r.exists(heartbeat_key):
                    print("    ✓ Runner heartbeat active")
                else:
                    print("    ✗ No runner heartbeat (disconnected?)")

    print()


def check_specific_session(session_id):
    """Check details for a specific session."""
    print(f"=== SESSION DETAILS: {session_id} ===")

    # Check if session exists
    session_key = f"session:{session_id}"
    if r.exists(session_key):
        session_data = json.loads(r.get(session_key))
        print(f"Session exists: {json.dumps(session_data, indent=2)}")
    else:
        print("Session not found in Redis")

    # Check for mappings TO this session
    print("\nMappings TO this session:")
    all_mappings = r.keys("session_mapping:*")
    for mapping_key in all_mappings:
        if not mapping_key.startswith("session_mapping_reverse:"):
            mapped_to = r.get(mapping_key)
            if mapped_to == session_id:
                original_id = mapping_key.replace("session_mapping:", "")
                print(f"  {original_id} -> {session_id}")

                # Check runner status
                if r.exists(f"runner:heartbeat:{original_id}"):
                    print(f"    ✓ Runner {original_id} is connected")
                else:
                    print(f"    ✗ Runner {original_id} is NOT connected")

    # Check for mappings FROM this session
    mapping_from = r.get(f"session_mapping:{session_id}")
    if mapping_from:
        print(f"\nThis session maps to: {mapping_from}")
        print("  ^ This could be problematic if Studio session maps elsewhere")

    # Check WebSocket registry (would need async for full check)
    print("\nWebSocket connections:")
    print("  (Would need async Redis client for full registry check)")

    print()


def main():
    """Main debug function."""
    print("Warm Pool Studio Debug Tool\n")

    # Check warm pool status
    check_warm_pool_status()

    # Check session mappings
    check_session_mappings()

    # If session ID provided, check specific session
    if len(sys.argv) > 1:
        session_id = sys.argv[1]
        check_specific_session(session_id)
    else:
        print("Tip: Run with a session ID to debug specific session")
        print(
            "Example: python debug_warm_pool_studio.py 7ebe8559-c4ff-419e-bf78-c973d63301b0"
        )


if __name__ == "__main__":
    main()
