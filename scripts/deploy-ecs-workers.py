#!/usr/bin/env python3
"""
Deploy ECS workers to AWS
"""
import json
import sys

import boto3

# Configuration
AWS_REGION = "us-west-1"
CLUSTER_NAME = "keystone-cluster"
VPC_ID = "vpc-02e7134f34334b1c3"
SUBNET_ID = "subnet-0f5c7b0f3323a5bf2"
SECURITY_GROUP = "sg-0ef1e80c90827cd68"


def create_cluster_if_not_exists(ecs_client):
    """Create ECS cluster if it doesn't exist"""
    try:
        response = ecs_client.describe_clusters(clusters=[CLUSTER_NAME])
        if not response["clusters"] or response["clusters"][0]["status"] != "ACTIVE":
            print(f"🔧 Creating ECS cluster: {CLUSTER_NAME}")
            ecs_client.create_cluster(clusterName=CLUSTER_NAME)
            print(f"✅ Cluster created: {CLUSTER_NAME}")
        else:
            print(f"✅ Cluster already exists: {CLUSTER_NAME}")
    except Exception as e:
        print(f"❌ Error checking/creating cluster: {e}")
        sys.exit(1)


def register_task_definitions(ecs_client):
    """Register task definitions for workers"""
    task_defs = [
        ("ecs/celery-runs-worker-task-def.json", "celery-runs-worker"),
        ("ecs/celery-suite-runs-worker-task-def.json", "celery-suite-runs-worker"),
    ]

    for task_file, family in task_defs:
        print(f"📋 Registering task definition: {family}")
        try:
            with open(task_file, "r") as f:
                task_def = json.load(f)

            # Register the task definition
            response = ecs_client.register_task_definition(**task_def)
            revision = response["taskDefinition"]["revision"]
            print(f"✅ Registered {family}:{revision}")
        except Exception as e:
            print(f"❌ Error registering {family}: {e}")
            sys.exit(1)


def create_services(ecs_client):
    """Create or update ECS services"""
    services = [
        {
            "name": "celery-runs-worker",
            "taskDefinition": "celery-runs-worker",
            "desiredCount": 1,
            "queue": "runs",
        },
        {
            "name": "celery-suite-runs-worker",
            "taskDefinition": "celery-suite-runs-worker",
            "desiredCount": 1,
            "queue": "suite_runs",
        },
    ]

    for service in services:
        print(f"🚀 Creating/updating service: {service['name']}")
        try:
            # Check if service exists
            response = ecs_client.describe_services(
                cluster=CLUSTER_NAME, services=[service["name"]]
            )

            if response["services"] and response["services"][0]["status"] == "ACTIVE":
                # Update existing service
                print("  Updating existing service...")
                ecs_client.update_service(
                    cluster=CLUSTER_NAME,
                    service=service["name"],
                    taskDefinition=service["taskDefinition"],
                    desiredCount=service["desiredCount"],
                    forceNewDeployment=True,
                )
            else:
                # Create new service
                print("  Creating new service...")
                ecs_client.create_service(
                    cluster=CLUSTER_NAME,
                    serviceName=service["name"],
                    taskDefinition=service["taskDefinition"],
                    desiredCount=service["desiredCount"],
                    launchType="FARGATE",
                    networkConfiguration={
                        "awsvpcConfiguration": {
                            "subnets": [SUBNET_ID],
                            "securityGroups": [SECURITY_GROUP],
                            "assignPublicIp": "DISABLED",
                        }
                    },
                    platformVersion="LATEST",
                )
            print(f"✅ Service {service['name']} deployed")
        except Exception as e:
            print(f"❌ Error with service {service['name']}: {e}")
            # Continue with next service


def main():
    """Main deployment function"""
    print("🚀 Deploying ECS Workers to AWS")
    print("================================")
    print(f"Region: {AWS_REGION}")
    print(f"Cluster: {CLUSTER_NAME}")
    print(f"VPC: {VPC_ID}")
    print(f"Subnet: {SUBNET_ID}")
    print(f"Security Group: {SECURITY_GROUP}")
    print()

    # Initialize ECS client
    ecs_client = boto3.client("ecs", region_name=AWS_REGION)

    # Create cluster if needed
    create_cluster_if_not_exists(ecs_client)

    # Register task definitions
    register_task_definitions(ecs_client)

    # Create/update services
    create_services(ecs_client)

    print("\n✅ Deployment complete!")
    print("\nTo check service status:")
    print(f"  aws ecs list-services --cluster {CLUSTER_NAME} --region {AWS_REGION}")
    print(
        f"  aws ecs describe-services --cluster {CLUSTER_NAME} --services celery-runs-worker celery-suite-runs-worker --region {AWS_REGION}"
    )


if __name__ == "__main__":
    main()
