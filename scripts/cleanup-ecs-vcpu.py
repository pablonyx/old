#!/usr/bin/env python3
"""
Emergency ECS vCPU cleanup script
Frees up vCPUs by stopping old/unused ECS tasks
"""
import argparse
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List

import boto3


def get_ecs_client(region: str = "us-west-1"):
    """Get ECS client"""
    return boto3.client("ecs", region_name=region)


def get_running_tasks(ecs_client, cluster: str) -> List[str]:
    """Get all running tasks in cluster"""
    tasks = []
    next_token = None

    while True:
        params = {"cluster": cluster, "desiredStatus": "RUNNING"}
        if next_token:
            params["nextToken"] = next_token

        response = ecs_client.list_tasks(**params)
        tasks.extend(response.get("taskArns", []))

        next_token = response.get("nextToken")
        if not next_token:
            break

    return tasks


def get_task_details(
    ecs_client, cluster: str, task_arns: List[str]
) -> List[Dict[str, Any]]:
    """Get details for tasks"""
    if not task_arns:
        return []

    # ECS describe-tasks has a limit of 100 tasks per call
    task_details = []
    for i in range(0, len(task_arns), 100):
        batch = task_arns[i : i + 100]
        response = ecs_client.describe_tasks(cluster=cluster, tasks=batch)
        task_details.extend(response.get("tasks", []))

    return task_details


def calculate_vcpu_usage(tasks: List[Dict[str, Any]]) -> Dict[str, Any]:
    """Calculate vCPU usage from tasks"""
    total_vcpus = 0
    task_breakdown = {}

    for task in tasks:
        cpu_units = int(task.get("cpu", "0"))
        vcpus = cpu_units / 1024.0
        total_vcpus += vcpus

        # Extract task family and ID
        task_arn = task["taskArn"]
        task_id = task_arn.split("/")[-1]
        task_def = task.get("taskDefinitionArn", "").split("/")[-1].split(":")[0]

        # Get runtime
        started_at = task.get("startedAt")
        runtime = "Unknown"
        if started_at:
            runtime_delta = datetime.now(timezone.utc) - started_at
            hours = runtime_delta.total_seconds() / 3600
            runtime = f"{hours:.1f}h"

        task_breakdown[task_id] = {
            "family": task_def,
            "vcpus": vcpus,
            "memory": task.get("memory", "Unknown"),
            "runtime": runtime,
            "started_at": started_at,
            "arn": task_arn,
        }

    return {
        "total_vcpus": total_vcpus,
        "task_count": len(tasks),
        "tasks": task_breakdown,
    }


def find_old_tasks(tasks: List[Dict[str, Any]], hours: int = 2) -> List[Dict[str, Any]]:
    """Find tasks older than specified hours"""
    old_tasks = []
    cutoff_time = datetime.now(timezone.utc) - timedelta(hours=hours)

    for task in tasks:
        started_at = task.get("startedAt")
        if started_at and started_at < cutoff_time:
            old_tasks.append(task)

    return old_tasks


def find_warm_pool_tasks(tasks: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Find warm pool runner tasks (idle for >30 min)"""
    warm_pool_tasks = []

    for task in tasks:
        task_def = task.get("taskDefinitionArn", "")
        if "test-runner" in task_def:
            # Warm pool tasks are typically idle for more than 30 minutes
            started_at = task.get("startedAt")
            if started_at:
                runtime_delta = datetime.now(timezone.utc) - started_at
                if runtime_delta.total_seconds() > 1800:  # 30 minutes
                    warm_pool_tasks.append(task)

    return warm_pool_tasks


def stop_tasks(
    ecs_client, cluster: str, tasks: List[Dict[str, Any]], reason: str
) -> int:
    """Stop specified tasks"""
    stopped_count = 0

    for task in tasks:
        try:
            ecs_client.stop_task(cluster=cluster, task=task["taskArn"], reason=reason)
            stopped_count += 1
            task_id = task["taskArn"].split("/")[-1]
            print(f"✓ Stopped task {task_id}")
        except Exception as e:
            print(f"✗ Failed to stop task {task['taskArn']}: {e}")

    return stopped_count


def main():
    parser = argparse.ArgumentParser(description="Cleanup ECS tasks to free vCPUs")
    parser.add_argument(
        "--cluster", default="keystone-cluster", help="ECS cluster name"
    )
    parser.add_argument("--region", default="us-west-1", help="AWS region")
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Show what would be done without doing it",
    )
    parser.add_argument(
        "--old-hours",
        type=int,
        default=2,
        help="Consider tasks older than this many hours as old",
    )
    parser.add_argument(
        "--stop-old", action="store_true", help="Stop tasks older than --old-hours"
    )
    parser.add_argument(
        "--stop-warm-pool", action="store_true", help="Stop idle warm pool runner tasks"
    )
    parser.add_argument(
        "--force", action="store_true", help="Skip confirmation prompts"
    )

    args = parser.parse_args()

    # Initialize ECS client
    ecs_client = get_ecs_client(args.region)

    print(f"🔍 Analyzing ECS cluster: {args.cluster}")
    print("=" * 60)

    # Get all running tasks
    task_arns = get_running_tasks(ecs_client, args.cluster)
    if not task_arns:
        print("No running tasks found!")
        return

    # Get task details
    tasks = get_task_details(ecs_client, args.cluster, task_arns)

    # Calculate vCPU usage
    usage = calculate_vcpu_usage(tasks)

    print("\n📊 vCPU Usage Summary:")
    print(f"   Total vCPUs in use: {usage['total_vcpus']:.1f}")
    print(f"   Running tasks: {usage['task_count']}")
    print("\n📋 Task Breakdown:")
    print(f"{'Task ID':<20} {'Family':<25} {'vCPUs':<8} {'Memory':<10} {'Runtime':<10}")
    print("-" * 80)

    for task_id, info in sorted(
        usage["tasks"].items(), key=lambda x: x[1]["runtime"], reverse=True
    ):
        print(
            f"{task_id[:20]:<20} {info['family'][:25]:<25} {info['vcpus']:<8.1f} {info['memory']:<10} {info['runtime']:<10}"
        )

    # Find old tasks
    old_tasks = find_old_tasks(tasks, args.old_hours)
    if old_tasks:
        old_vcpus = sum(int(t.get("cpu", "0")) / 1024.0 for t in old_tasks)
        print(
            f"\n⏰ Found {len(old_tasks)} tasks older than {args.old_hours} hours (using {old_vcpus:.1f} vCPUs)"
        )

    # Find warm pool tasks
    warm_pool_tasks = find_warm_pool_tasks(tasks)
    if warm_pool_tasks:
        warm_vcpus = sum(int(t.get("cpu", "0")) / 1024.0 for t in warm_pool_tasks)
        print(
            f"\n🏊 Found {len(warm_pool_tasks)} idle warm pool tasks (using {warm_vcpus:.1f} vCPUs)"
        )

    # Stop tasks if requested
    total_stopped = 0

    if args.stop_old and old_tasks:
        print(f"\n🛑 Stopping {len(old_tasks)} old tasks...")
        if not args.dry_run:
            if args.force or input("Continue? (y/N): ").lower() == "y":
                total_stopped += stop_tasks(
                    ecs_client,
                    args.cluster,
                    old_tasks,
                    f"Cleanup: Task older than {args.old_hours} hours",
                )
        else:
            print("(DRY RUN - no tasks will be stopped)")

    if args.stop_warm_pool and warm_pool_tasks:
        print(f"\n🛑 Stopping {len(warm_pool_tasks)} idle warm pool tasks...")
        if not args.dry_run:
            if args.force or input("Continue? (y/N): ").lower() == "y":
                total_stopped += stop_tasks(
                    ecs_client,
                    args.cluster,
                    warm_pool_tasks,
                    "Cleanup: Idle warm pool task",
                )
        else:
            print("(DRY RUN - no tasks will be stopped)")

    if total_stopped > 0:
        freed_vcpus = total_stopped * 2  # Assuming average 2 vCPUs per task
        print(
            f"\n✅ Stopped {total_stopped} tasks, freed approximately {freed_vcpus} vCPUs"
        )

    # Get service quotas
    try:
        quotas_client = boto3.client("service-quotas", region_name=args.region)
        quota_response = quotas_client.get_service_quota(
            ServiceCode="fargate", QuotaCode="L-3032A538"
        )
        quota_value = quota_response["Quota"]["Value"]
        usage_percent = (usage["total_vcpus"] / quota_value) * 100

        print("\n📈 Quota Status:")
        print(f"   Fargate On-Demand vCPU quota: {quota_value}")
        print(f"   Current usage: {usage_percent:.1f}%")

        if usage_percent > 80:
            print("\n⚠️  WARNING: vCPU usage is above 80% of quota!")
            print("   Consider requesting a quota increase")

    except Exception as e:
        print(f"\n⚠️  Could not retrieve quota information: {e}")


if __name__ == "__main__":
    main()
