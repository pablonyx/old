#!/bin/bash
# Simplified auto-scaling setup using reliable metrics

set -e

REGION="us-west-2"
CLUSTER="keystone-cluster"

echo "🚀 Setting up simple, reliable auto-scaling"

# 1. CPU-based scaling for API service
aws application-autoscaling register-scalable-target \
    --service-namespace ecs \
    --resource-id "service/$CLUSTER/api-svc" \
    --scalable-dimension ecs:service:DesiredCount \
    --min-capacity 2 \
    --max-capacity 10 \
    --region $REGION

aws application-autoscaling put-scaling-policy \
    --policy-name cpu-scaling \
    --service-namespace ecs \
    --resource-id "service/$CLUSTER/api-svc" \
    --scalable-dimension ecs:service:DesiredCount \
    --policy-type TargetTrackingScaling \
    --target-tracking-scaling-policy-configuration '{
        "PredefinedMetricSpecification": {
            "PredefinedMetricType": "ECSServiceAverageCPUUtilization"
        },
        "TargetValue": 60.0,
        "ScaleInCooldown": 300,
        "ScaleOutCooldown": 60
    }' \
    --region $REGION

echo "✅ CPU-based auto-scaling configured"

# 2. Simple queue depth alarms (for monitoring, not scaling)
for queue in runs ai; do
    aws cloudwatch put-metric-alarm \
        --alarm-name "$queue-queue-depth-warning" \
        --alarm-description "Alert when $queue queue is backing up" \
        --metric-name QueueDepth \
        --namespace Keystone/Queues \
        --statistic Average \
        --period 300 \
        --threshold 100 \
        --comparison-operator GreaterThanThreshold \
        --evaluation-periods 2 \
        --dimensions Name=QueueName,Value=$queue \
        --region $REGION || echo "Alarm already exists"
done

echo "✅ Queue monitoring alarms created"

echo "
📊 Auto-scaling is now configured with:
- CPU-based scaling (60% target)
- Min: 2 tasks, Max: 10 tasks
- Queue depth monitoring (alerts only)

This is simpler and more reliable than complex queue-based scaling!"
