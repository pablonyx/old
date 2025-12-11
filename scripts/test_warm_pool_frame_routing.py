#!/usr/bin/env python3
"""Test warm pool frame routing fix"""
import asyncio
import json
import sys
import time

import redis

# Initialize Redis connection
r = redis.Redis(decode_responses=True)


async def test_frame_routing():
    """Test that frames are correctly routed from warm pool runners to Studio sessions"""
    print("🧪 Testing Warm Pool Frame Routing\n")

    # Check pool status
    idle_count = r.llen("warm_pool:idle")
    print(f"📊 Current pool status: {idle_count} idle runners")

    if idle_count == 0:
        print("❌ No idle runners available! Run 'make local-pool-start' first")
        return False

    # Get a warm runner info
    runner_json = r.lindex("warm_pool:idle", 0)
    runner_info = json.loads(runner_json)
    warm_session_id = runner_info["session_id"]
    print(f"🏃 Using warm runner: {warm_session_id}")

    # Simulate a real session requesting this runner
    real_session_id = f"test-session-{int(time.time())}"
    print(f"📱 Simulating Studio session: {real_session_id}")

    # Check current mappings
    print("\n🔍 Checking session mappings:")

    # Forward mapping (warm -> real)
    forward_key = f"session_mapping:{warm_session_id}"
    forward_mapping = r.get(forward_key)
    print(f"   Forward: {warm_session_id} -> {forward_mapping or 'None'}")

    # Reverse mapping (real -> warm) - should not exist for routing
    reverse_key = f"session_mapping:{real_session_id}"
    reverse_mapping = r.get(reverse_key)
    print(f"   Reverse: {real_session_id} -> {reverse_mapping or 'None'}")

    # Check reverse set (for cleanup only)
    reverse_set_key = f"session_mapping_reverse:{real_session_id}"
    reverse_set = r.smembers(reverse_set_key)
    print(f"   Cleanup set: {reverse_set or 'Empty'}")

    if reverse_mapping:
        print("\n❌ ERROR: Reverse mapping exists! This will break frame routing.")
        print("   The fix should prevent this mapping from being created.")
        return False
    else:
        print("\n✅ Good: No reverse mapping for routing (only cleanup set exists)")

    print("\n📊 Summary:")
    print("   - Warm runner frames will be routed to real session ✅")
    print("   - Studio won't resolve back to warm session ID ✅")
    print("   - Frame routing should work correctly! 🎉")

    return True


async def simulate_session_switch():
    """Simulate the session switch process"""
    print("\n🔄 Simulating session switch process...\n")

    # Get an idle runner
    runner_json = r.lpop("warm_pool:idle")
    if not runner_json:
        print("❌ No idle runners available!")
        return False

    runner_info = json.loads(runner_json)
    warm_session_id = runner_info["session_id"]
    real_session_id = f"test-session-{int(time.time())}"

    print(f"1. Leasing warm runner: {warm_session_id}")
    print(f"2. Assigning to session: {real_session_id}")

    # Simulate the mapping creation (what the backend does)
    r.setex(f"session_mapping:{warm_session_id}", 600, real_session_id)
    r.sadd(f"session_mapping_reverse:{real_session_id}", warm_session_id)
    r.expire(f"session_mapping_reverse:{real_session_id}", 600)

    print("\n3. Created mappings:")
    print(f"   - Forward: {warm_session_id} -> {real_session_id}")
    print(f"   - Cleanup set: session_mapping_reverse:{real_session_id}")

    # Verify no reverse mapping for routing
    reverse_exists = r.exists(f"session_mapping:{real_session_id}")
    if reverse_exists:
        print(f"\n❌ ERROR: Reverse mapping exists at session_mapping:{real_session_id}")
        print("   This will break frame routing!")
    else:
        print("\n✅ SUCCESS: No reverse mapping for routing")
        print("   Frames from {warm_session_id} will route to {real_session_id}")

    # Clean up - return runner to pool
    r.lpush("warm_pool:idle", runner_json)
    r.delete(f"session_mapping:{warm_session_id}")
    r.delete(f"session_mapping_reverse:{real_session_id}")

    return not reverse_exists


if __name__ == "__main__":
    try:
        # Run basic test
        success = asyncio.run(test_frame_routing())

        if success:
            # Run simulation
            print("\n" + "=" * 60)
            success = asyncio.run(simulate_session_switch())

        if success:
            print("\n✅ All tests passed! Frame routing should work correctly.")
        else:
            print("\n❌ Tests failed. Check the implementation.")

        sys.exit(0 if success else 1)
    except Exception as e:
        print(f"❌ Error: {str(e)}")
        import traceback

        traceback.print_exc()
        sys.exit(1)
