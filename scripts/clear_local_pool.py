#!/usr/bin/env python
"""Clear the local warm pool by purging Redis lists and stopping all containers"""
import json
import subprocess

import redis

# Initialize Redis connection
r = redis.Redis(decode_responses=True)


def stop_container(container_id):
    """Stop and remove a Docker container"""
    try:
        # First try to stop the container
        subprocess.run(
            ["docker", "stop", container_id], capture_output=True, text=True, timeout=10
        )
        # Then remove it
        result = subprocess.run(
            ["docker", "rm", "-f", container_id], capture_output=True, text=True
        )
        if result.returncode == 0:
            print(f"  🗑️  Removed container: {container_id[:12]}")
        else:
            print(
                f"  ⚠️  Failed to remove container {container_id[:12]}: {result.stderr}"
            )
    except subprocess.TimeoutExpired:
        print(f"  ⚠️  Timeout stopping container {container_id[:12]}, forcing removal")
        subprocess.run(["docker", "rm", "-f", container_id], capture_output=True)
    except Exception as e:
        print(f"  ❌ Error stopping container {container_id[:12]}: {str(e)}")


def purge_pool(key_name):
    """Purge a Redis list/set and stop all associated containers"""
    print(f"\n🧹 Clearing {key_name}...")

    containers_stopped = 0

    if key_name == "warm_pool:idle":
        # For lists, use LPOP to remove items
        while True:
            raw = r.lpop(key_name)
            if not raw:
                break
            try:
                meta = json.loads(raw)
                container_id = meta.get("container_id")
                if container_id:
                    stop_container(container_id)
                    containers_stopped += 1
            except (json.JSONDecodeError, KeyError) as e:
                print(f"  ⚠️  Failed to parse entry: {e}")

    elif key_name == "warm_pool:in_use":
        # For sets, get all members first then remove
        members = r.smembers(key_name)
        for raw in members:
            try:
                meta = json.loads(raw)
                container_id = meta.get("container_id")
                if container_id:
                    stop_container(container_id)
                    containers_stopped += 1
            except (json.JSONDecodeError, KeyError) as e:
                print(f"  ⚠️  Failed to parse entry: {e}")

        # Clear the set
        r.delete(key_name)

    return containers_stopped


def main():
    """Main function to clear the local warm pool"""
    print("🏊 Clearing local warm pool...")

    # Check current pool status before clearing
    idle_count = r.llen("warm_pool:idle")
    in_use_count = r.scard("warm_pool:in_use")

    if idle_count == 0 and in_use_count == 0:
        print("📭 Pool is already empty")
        return

    print(f"📊 Current pool: {idle_count} idle, {in_use_count} in use")

    # Purge both pools
    total_stopped = 0
    for pool_key in ["warm_pool:idle", "warm_pool:in_use"]:
        total_stopped += purge_pool(pool_key)

    # Also clean up any orphaned warm-* containers
    print("\n🔍 Checking for orphaned warm-* containers...")
    try:
        result = subprocess.run(
            [
                "docker",
                "ps",
                "-a",
                "--format",
                "{{.ID}} {{.Names}}",
                "--filter",
                "name=warm-",
            ],
            capture_output=True,
            text=True,
        )
        if result.stdout:
            lines = result.stdout.strip().split("\n")
            for line in lines:
                if line:
                    container_id = line.split()[0]
                    stop_container(container_id)
                    total_stopped += 1
    except Exception as e:
        print(f"  ⚠️  Failed to check for orphaned containers: {e}")

    print(f"\n🔥 Local pool cleared! Removed {total_stopped} containers")

    # Verify pools are empty
    idle_count = r.llen("warm_pool:idle")
    in_use_count = r.scard("warm_pool:in_use")
    print(f"📊 Final pool status: {idle_count} idle, {in_use_count} in use")


if __name__ == "__main__":
    main()
