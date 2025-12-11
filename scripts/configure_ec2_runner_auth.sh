#!/bin/bash
# Configure runner authentication on EC2 instance

echo "🔐 Adding runner authentication to EC2 instance..."

ssh -i ~/STD2.pem ec2-user@13.56.224.131 'bash -s' << 'EOF'
# Check if platform directory exists
if [ ! -d ~/platform ]; then
    echo "Creating platform directory..."
    mkdir -p ~/platform
fi

# Add runner authentication to .env.production
echo "Adding runner authentication variables..."
echo 'RUNNER_API_KEY=c54c6efe-2608-4e61-8e6a-37362510964b' >> ~/platform/.env.production
echo 'RUNNER_AUTH_ENABLED=true' >> ~/platform/.env.production

# Remove duplicates if any
sort -u ~/platform/.env.production -o ~/platform/.env.production

# Show the last few lines to confirm
echo "✅ Runner authentication added!"
echo "Last 5 lines of .env.production:"
tail -n 5 ~/platform/.env.production
EOF

echo ""
echo "✅ EC2 instance is now ready for CI/CD deployment!"
echo "🚀 You can now push to main branch to trigger deployment"
