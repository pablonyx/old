#!/bin/bash
# Fix JSON formatting and quotes in EC2 .env file

echo "🔧 Fixing formatting in EC2 .env.production file..."

ssh -i ~/STD2.pem ec2-user@13.56.224.131 'bash -s' << 'EOF'
cd ~/platform

# Create backup
cp .env.production .env.production.backup

# Fix ALLOWED_DOMAINS and ALLOWED_EMAILS - remove single quotes around arrays
echo "📝 Fixing JSON array formatting..."
sed -i "s/ALLOWED_DOMAINS='\\[/ALLOWED_DOMAINS=\\[/g" .env.production
sed -i "s/ALLOWED_EMAILS='\\[/ALLOWED_EMAILS=\\[/g" .env.production
sed -i "s/\\]'/\\]/g" .env.production

# Fix quotes around URLs
echo "📝 Removing quotes from URL environment variables..."
sed -i 's/WORKOS_REDIRECT_URI="\(.*\)"/WORKOS_REDIRECT_URI=\1/g' .env.production
sed -i 's/BACKEND_URL="\(.*\)"/BACKEND_URL=\1/g' .env.production
sed -i 's/FRONTEND_URL="\(.*\)"/FRONTEND_URL=\1/g' .env.production
sed -i 's/APP_URL="\(.*\)"/APP_URL=\1/g' .env.production
sed -i 's/FRONTEND_ORIGIN="\(.*\)"/FRONTEND_ORIGIN=\1/g' .env.production
sed -i 's/SLACK_REDIRECT_URI="\(.*\)"/SLACK_REDIRECT_URI=\1/g' .env.production

# Verify the fix
echo ""
echo "✅ Verifying the changes:"
echo "ALLOWED_DOMAINS:"
grep "ALLOWED_DOMAINS" .env.production | head -1
echo ""
echo "ALLOWED_EMAILS:"
grep "ALLOWED_EMAILS" .env.production | head -1
echo ""
echo "URL variables:"
grep -E "(WORKOS_REDIRECT_URI|BACKEND_URL|FRONTEND_URL|APP_URL)" .env.production | grep -v "^#"

echo ""
echo "✅ Formatting fixed!"
EOF

echo ""
echo "✅ EC2 .env file formatting fixed!"
echo "🚀 You may need to restart the API container: docker restart keystone-api"
