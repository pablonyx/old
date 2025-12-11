#!/bin/bash
set -e

echo "🚀 Complete Celery Worker Setup for Production"
echo "============================================="
echo ""

# Check AWS CLI
if ! command -v aws &> /dev/null; then
    echo "❌ AWS CLI not found. Please install it first."
    exit 1
fi

# Check Docker
if ! command -v docker &> /dev/null; then
    echo "❌ Docker not found. Please install it first."
    exit 1
fi

echo "✅ Prerequisites checked"
echo ""

# Step 1: Infrastructure setup
echo "📋 Step 1: Setting up infrastructure..."
./scripts/setup-worker-infrastructure.sh
echo ""

# Step 2: Build and deploy
echo "📦 Step 2: Building and deploying worker image..."
./scripts/deploy-workers.sh
echo ""

# Step 3: Create services
echo "🔧 Step 3: Creating ECS services..."
./scripts/create-ecs-services.sh
echo ""

# Step 4: Setup autoscaling
echo "⚡ Step 4: Configuring autoscaling..."
./scripts/setup-autoscaling.sh
echo ""

echo "🎉 Setup Complete!"
echo ""
echo "📊 Next Steps:"
echo "1. Configure production environment variables:"
echo "   ./scripts/configure-production.sh"
echo ""
echo "2. Monitor worker status:"
echo "   make worker-status"
echo ""
echo "3. View logs:"
echo "   make worker-logs-runs"
echo "   make worker-logs-suite"
echo ""
echo "4. Set up CloudWatch dashboard for monitoring"
echo ""
echo "📚 Full documentation: WORKER_SCALING_GUIDE.md"
