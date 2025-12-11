#!/usr/bin/env python3
"""Test script to verify local warm pool functionality"""
import json
import subprocess
import sys
import time

import redis


def run_command(cmd):
    """Run a shell command and return output"""
    result = subprocess.run(cmd, shell=True, capture_output=True, text=True)
    return result.returncode, result.stdout, result.stderr


def test_warm_pool():
    """Test the local warm pool implementation"""
    print("🧪 Testing Local Warm Pool Implementation\n")

    # Initialize Redis connection
    r = redis.Redis(decode_responses=True)

    # Step 1: Clear any existing pool
    print("1️⃣ Clearing any existing pool...")
    returncode, stdout, stderr = run_command("make local-pool-clear")
    if returncode != 0:
        print(f"❌ Failed to clear pool: {stderr}")
        return False
    print("✅ Pool cleared successfully\n")

    # Step 2: Check initial pool status
    print("2️⃣ Checking initial pool status...")
    idle_count = r.llen("warm_pool:idle")
    in_use_count = r.scard("warm_pool:in_use")
    print(f"   Idle: {idle_count}, In use: {in_use_count}")
    if idle_count != 0 or in_use_count != 0:
        print("❌ Pool not properly cleared")
        return False
    print("✅ Pool is empty as expected\n")

    # Step 3: Start local runners
    print("3️⃣ Starting 2 local runners...")
    # Note: Using a smaller count for testing
    returncode, stdout, stderr = run_command(
        "python3 scripts/spawn_local_runners.py --count 2"
    )
    if returncode != 0:
        print(f"❌ Failed to spawn runners: {stderr}")
        return False
    print("✅ Runners spawned successfully\n")

    # Step 4: Verify runners in pool
    print("4️⃣ Verifying runners in pool...")
    idle_count = r.llen("warm_pool:idle")
    print(f"   Found {idle_count} runners in idle pool")
    if idle_count != 2:
        print(f"❌ Expected 2 runners, found {idle_count}")
        return False

    # Check runner metadata
    runner_info = []
    for i in range(idle_count):
        raw = r.lindex("warm_pool:idle", i)
        try:
            meta = json.loads(raw)
            runner_info.append(meta)
            print(
                f"   Runner {i+1}: {meta['session_id']} (container: {meta['container_id'][:12]})"
            )
        except Exception:
            print("❌ Failed to parse runner metadata")
            return False
    print("✅ All runners have valid metadata\n")

    # Step 5: Verify Docker containers are running
    print("5️⃣ Verifying Docker containers...")
    for meta in runner_info:
        container_id = meta["container_id"]
        returncode, stdout, stderr = run_command(f"docker ps -q -f id={container_id}")
        if not stdout.strip():
            print(f"❌ Container {container_id[:12]} is not running")
            return False
        print(f"   ✓ Container {container_id[:12]} is running")
    print("✅ All containers are running\n")

    # Step 6: Simulate leasing a runner (like FlowExecutor would)
    print("6️⃣ Simulating runner lease...")
    # Pop from idle pool
    leased_raw = r.rpop("warm_pool:idle")
    if not leased_raw:
        print("❌ Failed to lease runner")
        return False

    leased_meta = json.loads(leased_raw)
    # Add to in-use set
    r.sadd("warm_pool:in_use", leased_raw)

    idle_count = r.llen("warm_pool:idle")
    in_use_count = r.scard("warm_pool:in_use")
    print(f"   Leased: {leased_meta['session_id']}")
    print(f"   Pool now: {idle_count} idle, {in_use_count} in use")
    print("✅ Runner lease successful\n")

    # Step 7: Return runner to pool
    print("7️⃣ Returning runner to pool...")
    # Remove from in-use
    r.srem("warm_pool:in_use", leased_raw)
    # Add back to idle
    r.lpush("warm_pool:idle", leased_raw)

    idle_count = r.llen("warm_pool:idle")
    in_use_count = r.scard("warm_pool:in_use")
    print(f"   Pool now: {idle_count} idle, {in_use_count} in use")
    print("✅ Runner returned successfully\n")

    # Step 8: Clear pool
    print("8️⃣ Clearing pool...")
    returncode, stdout, stderr = run_command("make local-pool-clear")
    if returncode != 0:
        print(f"❌ Failed to clear pool: {stderr}")
        return False

    # Verify containers are stopped
    time.sleep(2)  # Give Docker time to stop containers
    for meta in runner_info:
        container_id = meta["container_id"]
        returncode, stdout, stderr = run_command(
            f"docker ps -a -q -f id={container_id}"
        )
        if stdout.strip():
            print(f"⚠️  Container {container_id[:12]} still exists (may be stopping)")

    print("✅ Pool cleared successfully\n")

    return True


if __name__ == "__main__":
    print("=" * 60)
    print("LOCAL WARM POOL TEST")
    print("=" * 60 + "\n")

    try:
        success = test_warm_pool()

        if success:
            print("🎉 All tests passed! Local warm pool is working correctly.")
            print("\nTo use in development:")
            print("1. Copy backend/.env.example to backend/.env")
            print("2. Set CONTAINER_MODE=docker and LOCAL_DEV=false")
            print("3. Run: make local-pool-start")
            print("4. Start your backend and run tests/Studio")
            sys.exit(0)
        else:
            print("❌ Tests failed. Please check the errors above.")
            sys.exit(1)

    except Exception as e:
        print(f"💥 Unexpected error: {str(e)}")
        import traceback

        traceback.print_exc()
        sys.exit(1)
