#!/bin/bash
# Run Alembic migrations safely with rollback capability

set -e

echo "🗄️  Running database migrations..."

# Save current revision
CURRENT_REV=$(docker run --rm \
  --env-file /home/ec2-user/platform/.env.production \
  157466816238.dkr.ecr.us-west-1.amazonaws.com/keystone-api:latest \
  bash -c "cd /app/backend/app/db && alembic current" | tail -1 | awk '{print $1}')

echo "Current revision: $CURRENT_REV"

# Run migrations
if docker run --rm \
  --env-file /home/ec2-user/platform/.env.production \
  157466816238.dkr.ecr.us-west-1.amazonaws.com/keystone-api:latest \
  bash -c "cd /app/backend/app/db && alembic upgrade head"; then

  echo "✅ Migrations completed successfully"
else
  echo "❌ Migration failed! Rolling back to $CURRENT_REV"

  docker run --rm \
    --env-file /home/ec2-user/platform/.env.production \
    157466816238.dkr.ecr.us-west-1.amazonaws.com/keystone-api:latest \
    bash -c "cd /app/backend/app/db && alembic downgrade $CURRENT_REV"

  exit 1
fi
