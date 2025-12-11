#!/usr/bin/env python3
"""
Test warm pool integration with Studio.
This script simulates what happens when Studio requests a warm runner.
"""

import asyncio
import json
import time
from typing import Any, Dict

import httpx
import redis

# Configuration
API_URL = "http://localhost:8000"
REDIS_URL = "redis://localhost:6379"


async def get_warm_pool_status():
    """Get current warm pool status from API."""
    async with httpx.AsyncClient() as client:
        response = await client.get(f"{API_URL}/api/v1/worker/pool")
        return response.json()


async def start_worker_session(
    start_url: str = "https://example.com",
) -> Dict[str, Any]:
    """Start a worker session (should use warm pool)."""
    async with httpx.AsyncClient() as client:
        response = await client.post(
            f"{API_URL}/api/v1/worker/start", json={"startUrl": start_url}, timeout=30.0
        )
        if response.status_code != 200:
            print(f"Error starting worker: {response.status_code}")
            print(response.text)
            return None
        return response.json()


def check_redis_state(session_id: str):
    """Check Redis state for a session."""
    r = redis.Redis(decode_responses=True)

    print(f"\n=== REDIS STATE FOR SESSION {session_id} ===")

    # Check session exists
    session_key = f"session:{session_id}"
    if r.exists(session_key):
        print("✓ Session exists in Redis")
        session_data = json.loads(r.get(session_key))
        print(f"  Session data: {json.dumps(session_data, indent=2)}")
    else:
        print("✗ Session NOT found in Redis")

    # Check for mappings
    print("\nChecking mappings:")

    # Find any mappings TO this session
    all_mappings = r.keys("session_mapping:*")
    found_mapping = False
    for mapping_key in all_mappings:
        if not mapping_key.startswith("session_mapping_reverse:"):
            mapped_to = r.get(mapping_key)
            if mapped_to == session_id:
                original_id = mapping_key.replace("session_mapping:", "")
                print(f"✓ Found mapping: {original_id} -> {session_id}")
                found_mapping = True

                # Check if it's a warm runner
                if original_id.startswith("warm-"):
                    print("  This is a warm pool runner!")

                    # Check heartbeat
                    if r.exists(f"runner:heartbeat:{original_id}"):
                        print(f"  ✓ Runner {original_id} has active heartbeat")
                    else:
                        print(f"  ✗ Runner {original_id} has NO heartbeat")

    if not found_mapping:
        print("✗ No mappings found TO this session")

    # Check WebSocket registry
    print("\nChecking WebSocket connections:")
    # Check if runner is in registry (would need to check control connections)
    ws_registry_keys = r.keys("ws:registry:*")
    control_found = False
    steps_found = False

    for key in ws_registry_keys:
        try:
            data = r.get(key)
            if data and session_id in data:
                if ":control:" in key:
                    control_found = True
                    print("✓ Found CONTROL connection in registry")
                elif ":steps:" in key:
                    steps_found = True
                    print("✓ Found STEPS connection in registry")
        except:
            pass

    if not control_found:
        print("✗ No CONTROL connection found in registry")
    if not steps_found:
        print("⚠️  No STEPS connection found (Studio not connected yet?)")

    r.close()


async def test_warm_pool_flow():
    """Test the complete warm pool flow."""
    print("=== TESTING WARM POOL STUDIO INTEGRATION ===\n")

    # Step 1: Check initial pool status
    print("1. Checking warm pool status...")
    status = await get_warm_pool_status()
    print(f"   Idle: {status['idle']}, In-use: {status['in_use']}")

    if status["idle"] == 0:
        print("   ⚠️  No idle runners! The pool might be exhausted.")
        return

    # Step 2: Start a worker session
    print("\n2. Starting worker session (should use warm pool)...")
    start_time = time.time()
    worker = await start_worker_session()
    elapsed = time.time() - start_time

    if not worker:
        print("   ✗ Failed to start worker")
        return

    session_id = worker.get("sessionId")
    print(f"   ✓ Got session ID: {session_id}")
    print(f"   Time taken: {elapsed:.2f}s")

    if elapsed < 2.0:
        print("   ✓ Fast startup indicates warm pool was used!")
    else:
        print("   ⚠️  Slow startup might indicate fresh runner was started")

    # Step 3: Check pool status again
    print("\n3. Checking pool status after allocation...")
    new_status = await get_warm_pool_status()
    print(f"   Idle: {new_status['idle']} (was {status['idle']})")
    print(f"   In-use: {new_status['in_use']} (was {status['in_use']})")

    if new_status["idle"] < status["idle"]:
        print("   ✓ Idle count decreased - warm runner was allocated!")

    # Step 4: Check Redis state
    check_redis_state(session_id)

    # Step 5: Simulate Studio connection
    print("\n4. To complete the test:")
    print(f"   1. Open Studio at: http://localhost:3000/studio/{session_id}")
    print("   2. You should see the browser immediately (no black screen)")
    print("   3. Check browser console for WebSocket connection status")
    print("\n   Alternatively, check worker logs for frame forwarding messages")

    return session_id


async def main():
    """Main test function."""
    try:
        session_id = await test_warm_pool_flow()

        if session_id:
            print(f"\n✅ Test completed. Session ID: {session_id}")
            print("\nTo debug further, run:")
            print(f"python scripts/debug_warm_pool_studio.py {session_id}")
    except Exception as e:
        print(f"\n❌ Test failed with error: {e}")
        import traceback

        traceback.print_exc()


if __name__ == "__main__":
    asyncio.run(main())
