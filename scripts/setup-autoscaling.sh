#!/bin/bash
set -e

AWS_REGION="us-west-2"
CLUSTER_NAME="workers-cluster"

echo "⚡ Setting up autoscaling for Celery workers..."

# Register scalable targets
echo "🎯 Registering scalable targets..."

# Runs worker
aws application-autoscaling register-scalable-target \
  --service-namespace ecs \
  --resource-id service/${CLUSTER_NAME}/celery-runs-worker \
  --scalable-dimension ecs:service:DesiredCount \
  --min-capacity 1 \
  --max-capacity 20 \
  --region ${AWS_REGION}

# Suite runs worker
aws application-autoscaling register-scalable-target \
  --service-namespace ecs \
  --resource-id service/${CLUSTER_NAME}/celery-suite-runs-worker \
  --scalable-dimension ecs:service:DesiredCount \
  --min-capacity 1 \
  --max-capacity 10 \
  --region ${AWS_REGION}

echo "📈 Creating scaling policies..."

# Create custom CloudWatch metric for queue depth
cat > scaling-policy-runs.json <<EOF
{
  "TargetValue": 10.0,
  "PredefinedMetricSpecification": {
    "PredefinedMetricType": "ECSServiceAverageCPUUtilization"
  },
  "ScaleOutCooldown": 60,
  "ScaleInCooldown": 300
}
EOF

cat > scaling-policy-suite-runs.json <<EOF
{
  "TargetValue": 20.0,
  "PredefinedMetricSpecification": {
    "PredefinedMetricType": "ECSServiceAverageCPUUtilization"
  },
  "ScaleOutCooldown": 60,
  "ScaleInCooldown": 300
}
EOF

# Create scaling policies
aws application-autoscaling put-scaling-policy \
  --policy-name celery-runs-worker-cpu-scaling \
  --service-namespace ecs \
  --resource-id service/${CLUSTER_NAME}/celery-runs-worker \
  --scalable-dimension ecs:service:DesiredCount \
  --policy-type TargetTrackingScaling \
  --target-tracking-scaling-policy-configuration file://scaling-policy-runs.json \
  --region ${AWS_REGION}

aws application-autoscaling put-scaling-policy \
  --policy-name celery-suite-runs-worker-cpu-scaling \
  --service-namespace ecs \
  --resource-id service/${CLUSTER_NAME}/celery-suite-runs-worker \
  --scalable-dimension ecs:service:DesiredCount \
  --policy-type TargetTrackingScaling \
  --target-tracking-scaling-policy-configuration file://scaling-policy-suite-runs.json \
  --region ${AWS_REGION}

# Clean up
rm scaling-policy-runs.json scaling-policy-suite-runs.json

echo "✅ Autoscaling setup complete!"
echo ""
echo "Scaling configuration:"
echo "- Runs worker: 1-20 tasks, scales on CPU > 10%"
echo "- Suite runs worker: 1-10 tasks, scales on CPU > 20%"
