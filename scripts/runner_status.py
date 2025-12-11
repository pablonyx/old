#!/usr/bin/env python3
"""
Get detailed status of all runners and their task definitions.
Shows both ECS tasks and Redis warm pool state.
"""

import json
import sys
from collections import defaultdict
from datetime import datetime

try:
    import boto3
    import redis
except ImportError:
    print("❌ Missing dependencies. Install with:")
    print("   pip install boto3 redis")
    sys.exit(1)

# Configuration
CLUSTER = "keystone-cluster"
REGION = "us-west-1"
REDIS_HOST = "keystone-redis.vpo9py.0001.usw1.cache.amazonaws.com"
REDIS_PORT = 6379


def get_runner_tasks():
    """Get all running test-runner tasks from ECS."""
    ecs = boto3.client("ecs", region_name=REGION)

    # List all running tasks
    response = ecs.list_tasks(
        cluster=CLUSTER, family="test-runner", desiredStatus="RUNNING"
    )

    if not response["taskArns"]:
        return []

    # Get detailed task information
    tasks = ecs.describe_tasks(cluster=CLUSTER, tasks=response["taskArns"])

    return tasks["tasks"]


def get_warm_pool_status():
    """Get warm pool status from Redis."""
    try:
        r = redis.Redis(host=REDIS_HOST, port=REDIS_PORT, decode_responses=True)

        # Get pool status
        idle_runners = []
        idle_count = r.llen("warm_pool:idle")

        # Get idle runner details
        for i in range(idle_count):
            runner_json = r.lindex("warm_pool:idle", i)
            if runner_json:
                idle_runners.append(json.loads(runner_json))

        # Get in-use runners
        in_use_ids = list(r.smembers("warm_pool:in_use"))

        # Get active task definition
        active_task_def = r.get("runner:active_task_def") or "unknown"

        # Check deployment flag
        deploying = r.get("warm_pool:deploying") == "true"

        return {
            "idle_runners": idle_runners,
            "in_use_ids": in_use_ids,
            "active_task_def": active_task_def,
            "deploying": deploying,
        }
    except Exception as e:
        print(f"⚠️  Could not connect to Redis: {e}")
        return None


def format_task_info(task):
    """Extract relevant information from ECS task."""
    task_id = task["taskArn"].split("/")[-1].split(":")[0][:12]
    task_def = task["taskDefinitionArn"].split("/")[-1]
    status = task["lastStatus"]

    # Get start time
    started_at = task.get("startedAt")
    if started_at:
        started = started_at.strftime("%Y-%m-%d %H:%M:%S")
    else:
        started = "N/A"

    # Get session ID from environment
    session_id = "N/A"
    if "overrides" in task:
        for override in task.get("overrides", {}).get("containerOverrides", []):
            for env in override.get("environment", []):
                if env["name"] == "SESSION_ID":
                    session_id = env["value"]
                    break

    return {
        "task_id": task_id,
        "task_def": task_def,
        "status": status,
        "started": started,
        "session_id": session_id,
        "task_arn": task["taskArn"],
    }


def main():
    print("🔍 Runner Status Report")
    print("=" * 80)
    print(f"Generated at: {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}")
    print()

    # Get ECS tasks
    tasks = get_runner_tasks()

    if not tasks:
        print("📭 No runners currently running in ECS")
    else:
        # Group by task definition
        tasks_by_def = defaultdict(list)
        for task in tasks:
            info = format_task_info(task)
            tasks_by_def[info["task_def"]].append(info)

        # Print tasks grouped by definition
        print("🏃 Running Tasks:")
        print("-" * 80)
        print(f"{'Task ID':<15} {'Session ID':<25} {'Status':<10} {'Started':<20}")
        print("-" * 80)

        for task_def, task_list in sorted(tasks_by_def.items(), reverse=True):
            print(f"\n📦 Task Definition: {task_def} ({len(task_list)} runners)")
            for info in task_list:
                print(
                    f"{info['task_id']:<15} {info['session_id']:<25} "
                    f"{info['status']:<10} {info['started']:<20}"
                )

    # Get warm pool status
    print("\n" + "=" * 80)
    pool_status = get_warm_pool_status()

    if pool_status:
        print("🏊 Warm Pool Status:")
        print("-" * 80)
        print(f"Active Task Definition: {pool_status['active_task_def']}")
        print(f"Idle Runners: {len(pool_status['idle_runners'])}")
        print(f"In-Use Runners: {len(pool_status['in_use_ids'])}")

        if pool_status["deploying"]:
            print("\n⚠️  DEPLOYMENT IN PROGRESS - Pool is draining")

        # Show idle runner details
        if pool_status["idle_runners"]:
            print("\n📋 Idle Runner Details:")
            for runner in pool_status["idle_runners"]:
                print(
                    f"  - {runner.get('sessionId', 'unknown')} "
                    f"(Task: {runner.get('taskArn', 'unknown').split('/')[-1][:12]})"
                )

        # Show in-use runners
        if pool_status["in_use_ids"]:
            print("\n🔧 In-Use Sessions:")
            for session_id in pool_status["in_use_ids"]:
                print(f"  - {session_id}")

    # Summary statistics
    print("\n" + "=" * 80)
    print("📊 Summary:")
    print("-" * 80)

    if tasks:
        total_runners = len(tasks)
        print(f"Total Running Tasks: {total_runners}")

        # Count by task definition
        print("\nTasks by Definition:")
        for task_def, task_list in sorted(tasks_by_def.items(), reverse=True):
            percentage = (len(task_list) / total_runners) * 100
            print(f"  {task_def}: {len(task_list)} ({percentage:.1f}%)")

    print("\n💡 Useful Commands:")
    print("  - Watch logs: aws logs tail /ecs/test-runner --follow --region us-west-1")
    print(
        "  - Stop task: aws ecs stop-task --cluster keystone-cluster --task <task-id>"
    )
    print("  - Force pool refresh: make runner-pool-refresh")


if __name__ == "__main__":
    main()
