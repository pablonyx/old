#!/bin/bash
# Deploy debugging scripts to production
# Run this from your local machine

echo "Deploying debug scripts to production..."

# Server details
SERVER="ec2-user@13.56.224.131"
KEY="~/STD2.pem"

# Copy the scripts
echo "1. Copying scripts..."
scp -i $KEY scripts/prod_debug_pool.py $SERVER:/home/ec2-user/platform/scripts/
scp -i $KEY scripts/prod_monitor_pool.sh $SERVER:/home/ec2-user/platform/scripts/
scp -i $KEY scripts/prod_quick_check.sh $SERVER:/home/ec2-user/platform/scripts/
scp -i $KEY EASY_PROD_DEBUG.md $SERVER:/home/ec2-user/

# Make them executable
echo "2. Making scripts executable..."
ssh -i $KEY $SERVER "cd /home/ec2-user/platform && chmod +x scripts/prod_monitor_pool.sh scripts/prod_quick_check.sh"

echo "3. Testing quick check..."
ssh -i $KEY $SERVER "cd /home/ec2-user/platform && ./scripts/prod_quick_check.sh"

echo
echo "✅ Done! Debug scripts deployed."
echo
echo "To use them, SSH to the server and run:"
echo "  ./scripts/prod_quick_check.sh                    # Quick status check"
echo "  docker exec -it keystone-api python scripts/prod_debug_pool.py  # Real-time monitor"
echo
echo "Or just follow the EASY_PROD_DEBUG.md guide!"
