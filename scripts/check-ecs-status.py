#!/usr/bin/env python3

import boto3

ecs = boto3.client("ecs", region_name="us-west-1")

# Check services
services = ecs.describe_services(
    cluster="keystone-cluster",
    services=["celery-runs-worker", "celery-suite-runs-worker"],
)["services"]
print("Services Status:")
for s in services:
    print(
        f"  {s['serviceName']}: {s['status']} (Running: {s['runningCount']}/{s['desiredCount']})"
    )
    if s["deployments"]:
        print(
            f"    Latest deployment: {s['deployments'][0]['status']} - {s['deployments'][0]['taskDefinition'].split('/')[-1]}"
        )

# Check tasks
print("\nTasks:")
tasks = ecs.list_tasks(cluster="keystone-cluster")
if tasks["taskArns"]:
    task_details = ecs.describe_tasks(
        cluster="keystone-cluster", tasks=tasks["taskArns"]
    )["tasks"]
    for t in task_details:
        print(
            f"  {t['taskArn'].split('/')[-1]}: {t['lastStatus']} - {t['taskDefinitionArn'].split('/')[-1]}"
        )
        if t.get("stoppedReason"):
            print(f"    Stopped reason: {t['stoppedReason']}")
else:
    print("  No tasks running")

# Check recent events
print("\nRecent Events:")
for s in services:
    print(f"\n  {s['serviceName']}:")
    for event in s["events"][:3]:
        print(f"    {event['createdAt'].strftime('%H:%M:%S')}: {event['message']}")
