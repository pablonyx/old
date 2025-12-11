#!/usr/bin/env python
"""Spawn N local runner containers and push them to warm_pool:idle"""
import argparse
import asyncio
import json
import os
import sys
import uuid

import redis

# Add the backend directory to Python path so we can import container_manager
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from backend.app.container_manager import _start_local  # type: ignore # noqa: E402

parser = argparse.ArgumentParser(
    description="Spawn local runner containers for warm pool"
)
parser.add_argument(
    "--count", type=int, default=4, help="Number of runners to spawn (default: 4)"
)
args = parser.parse_args()

# Initialize Redis connection
r = redis.Redis(decode_responses=True)


async def main():
    """Main function to spawn runners and add them to the warm pool"""
    print(f"🏊 Starting {args.count} local runners for warm pool...")

    spawned = 0
    for i in range(args.count):
        try:
            # Generate a session ID in the warm pool format
            sid = f"warm-{uuid.uuid4().hex[:8]}"

            # Start the container using the existing _start_local function
            # Note: headless_mode=True to run without display
            container_info = await _start_local(sid, headless_mode=True)

            # Prepare metadata for Redis
            meta = {
                "session_id": sid,
                "container_id": container_info["container_id"],
                "container_type": "docker",
                "created_at": container_info.get("created_at", ""),
                "api_public_host": os.environ.get("API_PUBLIC_HOST", "localhost:8000"),
            }

            # Push to the idle pool (LPUSH for FIFO queue)
            r.lpush("warm_pool:idle", json.dumps(meta))

            spawned += 1
            print(
                f"  🥶 Added to idle pool: {sid} (container: {container_info['container_id'][:12]})"
            )

        except Exception as e:
            print(f"  ❌ Failed to spawn runner {i+1}: {str(e)}")
            continue

    print(f"\n✅ Successfully spawned {spawned}/{args.count} runners")

    # Show pool status
    idle_count = r.llen("warm_pool:idle")
    in_use_count = r.scard("warm_pool:in_use")
    print(f"📊 Pool status: {idle_count} idle, {in_use_count} in use")


if __name__ == "__main__":
    # Check environment variables
    if os.environ.get("CONTAINER_MODE") != "docker":
        print("⚠️  Warning: CONTAINER_MODE is not set to 'docker'")
        print("   Set CONTAINER_MODE=docker in your .env file for local warm pool")

    if os.environ.get("LOCAL_DEV") == "true":
        print("⚠️  Warning: LOCAL_DEV is set to 'true'")
        print("   Set LOCAL_DEV=false in your .env file to use real runner code path")

    asyncio.run(main())
