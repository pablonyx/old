#!/bin/bash

# Migration script from Vercel to Cloudflare Pages
# Run this from the project root

set -e

echo "🚀 Starting migration from Vercel to Cloudflare Pages..."

# Check if wrangler is installed
if ! command -v wrangler &> /dev/null; then
    echo "Installing Wrangler CLI..."
    npm install -g wrangler
fi

# Login to Cloudflare
echo "📝 Please login to Cloudflare..."
wrangler auth login

# Create Cloudflare Pages configuration
echo "📄 Creating wrangler.toml configuration..."
cat > wrangler.toml << EOF
name = "keystone-platform"
compatibility_date = "2024-01-15"

[env.production]
name = "keystone-platform"

[env.preview]
name = "keystone-platform-preview"

# Add your environment variables here
[env.production.vars]
NEXT_PUBLIC_API_URL = "https://your-api-domain.com"
NEXT_PUBLIC_API_BASE_URL = "https://your-api-domain.com"

[env.preview.vars]
NEXT_PUBLIC_API_URL = "https://staging-api-domain.com"
NEXT_PUBLIC_API_BASE_URL = "https://staging-api-domain.com"
EOF

# Update Next.js config for better static optimization
echo "⚙️  Updating Next.js configuration..."
cat > frontend/next.config.cloudflare.mjs << 'EOF'
/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  transpilePackages: ["lucide-react"],

  // Optimize for Cloudflare Pages
  output: 'export',
  trailingSlash: true,
  images: {
    unoptimized: true, // Cloudflare will handle image optimization
    domains: ['workoscdn.com', 'googleusercontent.com', 'google.com', 'app.wordware.ai', 'i0.wp.com'],
  },

  env: {
    NEXT_PUBLIC_LANDING_URL: process.env.NEXT_PUBLIC_LANDING_URL || 'https://your-domain.com/login'
  },

  // Handle API routes through environment variables
  async rewrites() {
    const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';

    return [
      {
        source: '/api/:path*',
        destination: `${apiUrl}/:path*`,
      },
      // ... other rewrites
    ];
  },
};

export default nextConfig;
EOF

# Create GitHub Actions workflow for deployment
echo "🔄 Creating GitHub Actions workflow..."
mkdir -p .github/workflows
cat > .github/workflows/cloudflare-deploy.yml << 'EOF'
name: Deploy to Cloudflare Pages

on:
  push:
    branches: [main, staging]
  pull_request:
    branches: [main]

jobs:
  deploy:
    runs-on: ubuntu-latest
    name: Deploy
    steps:
      - uses: actions/checkout@v4

      - name: Setup Node.js
        uses: actions/setup-node@v4
        with:
          node-version: '18'
          cache: 'npm'
          cache-dependency-path: 'frontend/package-lock.json'

      - name: Install dependencies
        run: |
          cd frontend
          npm ci

      - name: Generate OpenAPI client
        run: |
          cd frontend
          npm run openapi:generate

      - name: Build frontend
        run: |
          cd frontend
          cp next.config.cloudflare.mjs next.config.mjs
          npm run build

      - name: Deploy to Cloudflare Pages
        uses: cloudflare/pages-action@v1
        with:
          apiToken: ${{ secrets.CLOUDFLARE_API_TOKEN }}
          accountId: ${{ secrets.CLOUDFLARE_ACCOUNT_ID }}
          projectName: keystone-platform
          directory: frontend/out
          gitHubToken: ${{ secrets.GITHUB_TOKEN }}
EOF

# Create Cloudflare _headers file for better caching
echo "📦 Creating Cloudflare headers configuration..."
mkdir -p frontend/public
cat > frontend/public/_headers << 'EOF'
# Cloudflare Pages headers
/*
  X-Frame-Options: DENY
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin

# Cache static assets aggressively
/_next/static/*
  Cache-Control: public, max-age=31536000, immutable

# Cache images for 1 hour
/*.jpg
  Cache-Control: public, max-age=3600
/*.png
  Cache-Control: public, max-age=3600
/*.svg
  Cache-Control: public, max-age=3600
/*.webp
  Cache-Control: public, max-age=3600

# Don't cache HTML files
/*.html
  Cache-Control: public, max-age=0, must-revalidate
EOF

# Create Cloudflare redirects file
cat > frontend/public/_redirects << 'EOF'
# API proxying (if you want to proxy API calls through Cloudflare)
/api/* https://your-api-domain.com/:splat 200
/health https://your-api-domain.com/health 200
/session https://your-api-domain.com/session 200
/login https://your-api-domain.com/login 200
/callback https://your-api-domain.com/callback 200
/logout https://your-api-domain.com/logout 200
/me https://your-api-domain.com/me 200

# PostHog proxying
/ingest/static/* https://us-assets.i.posthog.com/static/:splat 200
/ingest/* https://us.i.posthog.com/:splat 200
/ingest/decide https://us.i.posthog.com/decide 200
EOF

echo "✅ Migration setup complete!"
echo ""
echo "Next steps:"
echo "1. Update your API domain in wrangler.toml and _redirects"
echo "2. Add CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID to GitHub secrets"
echo "3. Update your DNS to point to Cloudflare"
echo "4. Push to GitHub to trigger deployment"
echo ""
echo "🌐 Your site will be available at: https://keystone-platform.pages.dev"
