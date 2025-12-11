#!/usr/bin/env python3
"""
Manage the warm runner pool during deployments.
Ensures zero-downtime updates by draining old runners and starting new ones.
"""

import json
import sys
import time
from datetime import datetime

import boto3
import redis

# Configuration
REDIS_HOST = "keystone-redis.vpo9py.0001.usw1.cache.amazonaws.com"
REDIS_PORT = 6379
WARM_IDLE_KEY = "warm_pool:idle"
WARM_INUSE_KEY = "warm_pool:in_use"
DEPLOYMENT_FLAG_KEY = "warm_pool:deploying"
DESIRED_IDLE_COUNT = 5
MAX_DRAIN_TIME = 300  # 5 minutes


def main():
    """Main deployment process for warm pool."""
    print(f"🚀 Starting warm pool deployment at {datetime.now()}")

    try:
        # Connect to Redis
        r = redis.Redis(host=REDIS_HOST, port=REDIS_PORT, decode_responses=True)

        # Test connection
        r.ping()
        print("✅ Connected to Redis")
    except Exception as e:
        print(f"⚠️  Could not connect to Redis: {e}")
        print("   This is normal for initial deployment")
        print("   Skipping warm pool management")
        return 0

    try:
        # Set deployment flag to prevent new sessions
        r.set(DEPLOYMENT_FLAG_KEY, "true", ex=3600)  # 1 hour expiry
        print("✅ Set deployment flag - new sessions will cold-start")

        # Get current pool status
        idle_count = r.llen(WARM_IDLE_KEY)
        in_use_count = r.scard(WARM_INUSE_KEY)
        print(f"📊 Current pool: {idle_count} idle, {in_use_count} in-use")

        # Clear idle runners immediately
        if idle_count > 0:
            print(f"🗑️  Clearing {idle_count} idle runners...")
            idle_runners = []
            while True:
                runner_json = r.lpop(WARM_IDLE_KEY)
                if not runner_json:
                    break
                idle_runners.append(json.loads(runner_json))

            # Stop idle runners in ECS
            ecs = boto3.client("ecs", region_name="us-west-1")
            for runner in idle_runners:
                if "taskArn" in runner:
                    try:
                        ecs.stop_task(
                            cluster="keystone-cluster",
                            task=runner["taskArn"],
                            reason="Deployment - clearing idle pool",
                        )
                        print(f"  ✅ Stopped idle task: {runner['sessionId']}")
                    except Exception as e:
                        print(f"  ⚠️  Failed to stop {runner['sessionId']}: {e}")

        # Wait for in-use runners to complete (with timeout)
        if in_use_count > 0:
            print(f"⏳ Waiting for {in_use_count} in-use runners to complete...")
            start_time = time.time()

            while r.scard(WARM_INUSE_KEY) > 0:
                if time.time() - start_time > MAX_DRAIN_TIME:
                    remaining = r.scard(WARM_INUSE_KEY)
                    print(f"⚠️  Timeout reached - {remaining} runners still in use")
                    print("   These will be handled by the old task definition")
                    break

                in_use = r.scard(WARM_INUSE_KEY)
                elapsed = int(time.time() - start_time)
                print(f"   Still waiting: {in_use} in-use ({elapsed}s elapsed)")
                time.sleep(10)

        # Clear the deployment flag
        r.delete(DEPLOYMENT_FLAG_KEY)
        print("✅ Cleared deployment flag")

        # Update the active task definition in Redis
        try:
            # Get the latest task definition revision
            ecs = boto3.client("ecs", region_name="us-west-1")
            response = ecs.list_task_definitions(
                familyPrefix="test-runner", status="ACTIVE", sort="DESC", maxResults=1
            )
            if response["taskDefinitionArns"]:
                latest_task_def = response["taskDefinitionArns"][0]
                # Extract just the family:revision part
                task_def_name = latest_task_def.split("/")[-1]
                r.set("runner:active_task_def", task_def_name)
                print(f"✅ Updated active task definition in Redis to: {task_def_name}")
        except Exception as e:
            print(f"⚠️  Failed to update task definition in Redis: {e}")

        # The API server will automatically create new warm runners
        # with the updated task definition
        print(
            f"📝 Note: The API server will create {DESIRED_IDLE_COUNT} new warm runners"
        )
        print("✅ Warm pool deployment complete!")

    except Exception as e:
        print(f"❌ Error during warm pool management: {e}")
        print("   Continuing with deployment anyway...")
        return 0

    return 0


if __name__ == "__main__":
    sys.exit(main())
