#!/usr/bin/env python3
"""
Push Celery queue depth metrics to CloudWatch for autoscaling.
This should be run as a cron job or scheduled task.
"""
import os
from datetime import datetime

import boto3
import redis


def get_queue_depth(redis_client, queue_name):
    """Get the number of messages in a Celery queue."""
    # Celery uses the format "celery" as a prefix for queue keys
    celery_queue_name = "celery"
    return redis_client.llen(celery_queue_name)


def get_worker_count(ecs_client, cluster_name, service_name):
    """Get the number of running tasks for a service."""
    try:
        response = ecs_client.describe_services(
            cluster=cluster_name, services=[service_name]
        )
        if response["services"]:
            return response["services"][0]["runningCount"]
    except Exception as e:
        print(f"Error getting worker count: {e}")
    return 1  # Default to 1 to avoid division by zero


def main():
    # Configuration
    redis_url = os.environ.get("REDIS_URL", "redis://localhost:6379/0")
    aws_region = os.environ.get("AWS_REGION", "us-west-2")
    cluster_name = "workers-cluster"

    # Connect to Redis
    r = redis.from_url(redis_url)

    # Initialize AWS clients
    cloudwatch = boto3.client("cloudwatch", region_name=aws_region)
    ecs = boto3.client("ecs", region_name=aws_region)

    # Define queues and their corresponding services
    queues = {"runs": "celery-runs-worker", "suite_runs": "celery-suite-runs-worker"}

    # Collect and push metrics
    for queue_name, service_name in queues.items():
        # Get queue depth
        queue_depth = get_queue_depth(r, queue_name)

        # Get worker count
        worker_count = get_worker_count(ecs, cluster_name, service_name)

        # Calculate queue depth per worker
        queue_depth_per_worker = queue_depth / max(worker_count, 1)

        # Push metrics to CloudWatch
        cloudwatch.put_metric_data(
            Namespace="Celery",
            MetricData=[
                {
                    "MetricName": "QueueDepth",
                    "Dimensions": [{"Name": "Queue", "Value": queue_name}],
                    "Value": queue_depth,
                    "Timestamp": datetime.utcnow(),
                },
                {
                    "MetricName": "QueueDepthPerWorker",
                    "Dimensions": [{"Name": "Queue", "Value": queue_name}],
                    "Value": queue_depth_per_worker,
                    "Timestamp": datetime.utcnow(),
                },
                {
                    "MetricName": "WorkerCount",
                    "Dimensions": [{"Name": "Queue", "Value": queue_name}],
                    "Value": worker_count,
                    "Timestamp": datetime.utcnow(),
                },
            ],
        )

        print(
            f"Queue: {queue_name}, Depth: {queue_depth}, Workers: {worker_count}, Per Worker: {queue_depth_per_worker:.2f}"
        )


if __name__ == "__main__":
    main()
