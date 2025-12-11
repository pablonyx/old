#!/usr/bin/env python3
"""
ECS Task Management Script

Usage:
    python scripts/manage_ecs_tasks.py status
    python scripts/manage_ecs_tasks.py cleanup [--force] [--max-age-hours=2.0]
    python scripts/manage_ecs_tasks.py stop-task <task-arn>
"""

import argparse
import asyncio
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from backend.app.container_manager import (  # noqa: E402
    _boto3_client,
    cleanup_ecs_tasks,
    get_ecs_task_status,
)
from backend.app.core.config import Settings  # noqa: E402

settings = Settings()


async def show_status():
    """Display current ECS task status."""
    status = await get_ecs_task_status()

    if "error" in status:
        print(f"❌ Error: {status['error']}")
        return

    vcpu = status["vcpu_usage"]
    print(f"\n📊 ECS Cluster: {status['cluster']}")
    print(
        f"   vCPU Usage: {vcpu['total_vcpus_used']:.1f}/{vcpu['vcpu_limit']} ({vcpu['usage_percent']:.1f}%)"
    )
    print(f"   Available vCPUs: {vcpu['vcpus_available']:.1f}")
    print(f"   Running Tasks: {vcpu['running_tasks']}")

    if status["tasks"]:
        print("\n📋 Running Tasks:")
        print(
            f"{'Session ID':<40} {'Age (hrs)':<10} {'CPU':<6} {'Memory':<8} {'Status':<10}"
        )
        print("-" * 80)

        for task in status["tasks"]:
            session_id = (
                task["session_id"][:36] + "..."
                if len(task["session_id"]) > 36
                else task["session_id"]
            )
            print(
                f"{session_id:<40} {task['age_hours']:<10.1f} {task['cpu']:<6} {task['memory']:<8} {task['status']:<10}"
            )
    else:
        print("\n✅ No running tasks")


async def cleanup_tasks(force: bool = False, max_age_hours: float = 2.0):
    """Clean up old ECS tasks."""
    print(f"\n🧹 Starting cleanup (force={force}, max_age={max_age_hours} hours)...")

    result = await cleanup_ecs_tasks(force=force, max_age_hours=max_age_hours)

    if "error" in result:
        print(f"❌ Error: {result['error']}")
        return

    print(f"✅ Cleaned up {result['cleaned_tasks']} tasks")

    # Show updated status
    await show_status()


async def stop_task(task_arn: str):
    """Stop a specific ECS task."""
    try:
        ecs_client = _boto3_client("ecs")
        cluster = settings.CLUSTER

        print(f"\n🛑 Stopping task: {task_arn}")

        ecs_client.stop_task(
            cluster=cluster, task=task_arn, reason="Manual stop via management script"
        )

        print("✅ Task stop command sent successfully")

    except Exception as e:
        print(f"❌ Error stopping task: {e}")


async def main():
    parser = argparse.ArgumentParser(description="Manage ECS tasks")
    subparsers = parser.add_subparsers(dest="command", help="Command to run")

    # Status command
    subparsers.add_parser("status", help="Show current ECS task status")

    # Cleanup command
    cleanup_parser = subparsers.add_parser("cleanup", help="Clean up old tasks")
    cleanup_parser.add_argument("--force", action="store_true", help="Force cleanup")
    cleanup_parser.add_argument(
        "--max-age-hours", type=float, default=2.0, help="Maximum age in hours"
    )

    # Stop task command
    stop_parser = subparsers.add_parser("stop-task", help="Stop a specific task")
    stop_parser.add_argument("task_arn", help="Task ARN to stop")

    args = parser.parse_args()

    if not args.command:
        parser.print_help()
        return

    if args.command == "status":
        await show_status()
    elif args.command == "cleanup":
        await cleanup_tasks(force=args.force, max_age_hours=args.max_age_hours)
    elif args.command == "stop-task":
        await stop_task(args.task_arn)


if __name__ == "__main__":
    asyncio.run(main())
