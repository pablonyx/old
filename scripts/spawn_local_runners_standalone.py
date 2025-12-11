#!/usr/bin/env python3
"""Standalone version to spawn local runner containers without backend dependencies"""
import argparse
import json
import os
import subprocess
import uuid
from datetime import datetime

import redis

parser = argparse.ArgumentParser(
    description="Spawn local runner containers for warm pool"
)
parser.add_argument(
    "--count", type=int, default=4, help="Number of runners to spawn (default: 4)"
)
args = parser.parse_args()

# Initialize Redis connection
r = redis.Redis(decode_responses=True)


def start_runner_container(session_id):
    """Start a runner container using Docker directly"""
    # Get runner image from env or use default
    runner_image = os.environ.get("RUNNER_IMAGE", "runner-v2:latest")
    api_host = os.environ.get("API_PUBLIC_HOST", "host.docker.internal:8000")

    # Docker run command similar to what container_manager does
    cmd = [
        "docker",
        "run",
        "-d",
        "-e",
        f"SESSION_ID={session_id}",
        "-e",
        f"API_BASE_URL=http://{api_host}",
        "-e",
        f"CONTROL_WS=ws://{api_host}/api/v1/ws/control/{session_id}",  # Critical for WebSocket connection
        "-e",
        f"BACKEND_URL=http://{api_host}",  # Needed for AI assertions
        "-e",
        "HEADLESS=true",
        "-e",
        "DEBUG=true",
        "-e",
        "CONTAINER=true",
        "-e",
        "RUNNER_ALLOWED_HOSTNAMES=",
        "-e",
        f"S3_BUCKET={os.environ.get('S3_BUCKET', 'keystone-runs-dev')}",
        "-e",
        f"AWS_REGION={os.environ.get('AWS_REGION', 'us-west-1')}",
        "-p",
        "9222",  # Random port mapping for CDP
    ]

    # Add AWS credentials if available
    if os.environ.get("AWS_ACCESS_KEY_ID"):
        cmd.extend(["-e", f"AWS_ACCESS_KEY_ID={os.environ['AWS_ACCESS_KEY_ID']}"])
    if os.environ.get("AWS_SECRET_ACCESS_KEY"):
        cmd.extend(
            ["-e", f"AWS_SECRET_ACCESS_KEY={os.environ['AWS_SECRET_ACCESS_KEY']}"]
        )
    if os.environ.get("AWS_SESSION_TOKEN"):
        cmd.extend(["-e", f"AWS_SESSION_TOKEN={os.environ['AWS_SESSION_TOKEN']}"])

    # Add the runner image at the end
    cmd.append(runner_image)

    result = subprocess.run(cmd, capture_output=True, text=True)

    if result.returncode != 0:
        raise Exception(f"Failed to start container: {result.stderr}")

    container_id = result.stdout.strip()

    # Get the mapped port
    port_cmd = ["docker", "port", container_id, "9222"]
    port_result = subprocess.run(port_cmd, capture_output=True, text=True)

    if port_result.returncode == 0 and port_result.stdout:
        # Parse port from output like "0.0.0.0:55367"
        port = port_result.stdout.strip().split(":")[-1]
    else:
        port = "9222"  # fallback

    return {
        "container_id": container_id,
        "port": port,
        "created_at": datetime.utcnow().isoformat(),
    }


def main():
    """Main function to spawn runners and add them to the warm pool"""
    print(f"🏊 Starting {args.count} local runners for warm pool...")

    # Check if runner image exists
    check_cmd = ["docker", "images", "-q", "runner-v2:latest"]
    result = subprocess.run(check_cmd, capture_output=True, text=True)
    if not result.stdout.strip():
        print("❌ Error: runner-v2:latest image not found")
        print("   Please build the runner image first:")
        print("   cd runner-v2 && docker build -t runner-v2:latest .")
        return

    spawned = 0
    for i in range(args.count):
        try:
            # Generate a session ID in the warm pool format
            sid = f"warm-{uuid.uuid4().hex[:8]}"

            # Start the container
            container_info = start_runner_container(sid)

            # Prepare metadata for Redis - match exact format from _start_local
            meta = {
                "sessionId": sid,
                "container_id": container_info["container_id"],
                "devToolsUrl": f"http://localhost:{container_info['port']}/json/version",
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

    main()
