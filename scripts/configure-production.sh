#!/bin/bash
# Configure production environment variables for ECS workers

cat << 'EOF' > ecs/production-env.json
{
  "REDIS_URL": "Set your production Redis URL here (e.g., redis://your-elasticache-endpoint:6379/0)",
  "DATABASE_URL": "Set your production PostgreSQL URL here",
  "BACKEND_URL": "Set your production API URL here (e.g., https://api.withkeystone.com)",
  "WORKOS_API_KEY": "Set your production WorkOS API key",
  "WORKOS_CLIENT_ID": "Set your production WorkOS client ID",
  "SENDGRID_API_KEY": "Set your production SendGrid API key (if using email alerts)",
  "CLAUDE_API_KEY": "Set your production Claude API key",
  "ANTHROPIC_API_KEY": "Set your production Anthropic API key"
}
EOF

echo "⚠️  IMPORTANT: Production Configuration Required!"
echo ""
echo "Please edit ecs/production-env.json with your production values:"
echo ""
echo "1. REDIS_URL - Your ElastiCache Redis endpoint"
echo "2. DATABASE_URL - Your RDS PostgreSQL connection string"
echo "3. BACKEND_URL - Your production API URL"
echo "4. API Keys - Update all API keys with production values"
echo ""
echo "After updating, run:"
echo "  ./scripts/update-task-definitions.sh"
echo ""
echo "For security, consider using AWS Secrets Manager instead of hardcoding values."
