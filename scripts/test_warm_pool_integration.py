#!/usr/bin/env python3
"""Test that warm pool integration works with the backend"""
import json
import sys

import redis

# Initialize Redis connection
r = redis.Redis(decode_responses=True)


def main():
    print("🧪 Testing Warm Pool Integration\n")

    # Check pool status
    idle_count = r.llen("warm_pool:idle")
    in_use_count = r.scard("warm_pool:in_use")

    print("📊 Current pool status:")
    print(f"   - Idle runners: {idle_count}")
    print(f"   - In-use runners: {in_use_count}")

    if idle_count == 0:
        print("\n❌ No idle runners available!")
        print("   Run 'make local-pool-start' first")
        return False

    # Show runner details
    print("\n🏃 Available runners:")
    for i in range(min(idle_count, 5)):  # Show max 5
        raw = r.lindex("warm_pool:idle", i)
        if raw:
            meta = json.loads(raw)
            print(
                f"   {i+1}. {meta['session_id']} - Container: {meta['container_id'][:12]}"
            )
            print(f"      API Host: {meta.get('api_public_host', 'not set')}")

    print("\n✅ Warm pool is ready!")
    print("\n📝 Next steps to test:")
    print("1. Start the backend: make dev-backend")
    print("2. Start workers: make dev-workers")
    print("3. Open Studio or run a test")
    print("4. Watch as runners are leased from the pool automatically!")

    return True


if __name__ == "__main__":
    try:
        success = main()
        sys.exit(0 if success else 1)
    except Exception as e:
        print(f"❌ Error: {str(e)}")
        sys.exit(1)
