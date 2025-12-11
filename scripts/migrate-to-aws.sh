#!/bin/bash

# Migration script from Vercel to AWS Amplify + CloudFront
# Run this from the project root

set -e

echo "🚀 Starting migration from Vercel to AWS Amplify..."

# Check if AWS CLI is installed
if ! command -v aws &> /dev/null; then
    echo "❌ AWS CLI not found. Please install it first:"
    echo "   brew install awscli  # macOS"
    echo "   Or visit: https://aws.amazon.com/cli/"
    exit 1
fi

# Check if Amplify CLI is installed
if ! command -v amplify &> /dev/null; then
    echo "Installing Amplify CLI..."
    npm install -g @aws-amplify/cli
fi

echo "📝 Please ensure you have AWS credentials configured..."
aws sts get-caller-identity || {
    echo "❌ AWS credentials not configured. Run: aws configure"
    exit 1
}

# Initialize Amplify project
echo "🏗️  Initializing AWS Amplify project..."
cd frontend

# Create amplify.yml for build configuration
cat > amplify.yml << 'EOF'
version: 1
applications:
  - frontend:
      phases:
        preBuild:
          commands:
            - npm ci
            - npm run openapi:generate
        build:
          commands:
            - npm run build
      artifacts:
        baseDirectory: out
        files:
          - '**/*'
      cache:
        paths:
          - node_modules/**/*
          - .next/cache/**/*
    appRoot: frontend
EOF

# Update Next.js config for Amplify
cat > next.config.amplify.mjs << 'EOF'
/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  transpilePackages: ["lucide-react"],

  // Optimize for AWS Amplify
  output: 'export',
  trailingSlash: true,
  images: {
    unoptimized: true, // Use AWS CloudFront for image optimization
    domains: ['workoscdn.com', 'googleusercontent.com', 'google.com', 'app.wordware.ai', 'i0.wp.com'],
  },

  env: {
    NEXT_PUBLIC_LANDING_URL: process.env.NEXT_PUBLIC_LANDING_URL || 'https://your-domain.com/login'
  },

  async rewrites() {
    const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';

    return [
      {
        source: '/api/:path*',
        destination: `${apiUrl}/:path*`,
      },
      {
        source: '/health',
        destination: `${apiUrl}/health`,
      },
      {
        source: '/session',
        destination: `${apiUrl}/session`,
      },
      {
        source: '/login',
        destination: `${apiUrl}/login`,
      },
      {
        source: '/callback',
        destination: `${apiUrl}/callback`,
      },
      {
        source: '/logout',
        destination: `${apiUrl}/logout`,
      },
      {
        source: '/me',
        destination: `${apiUrl}/me`,
      },
      {
        source: '/ingest/static/:path*',
        destination: 'https://us-assets.i.posthog.com/static/:path*',
      },
      {
        source: '/ingest/:path*',
        destination: 'https://us.i.posthog.com/:path*',
      },
      {
        source: '/ingest/decide',
        destination: 'https://us.i.posthog.com/decide',
      },
      {
        source: '/static/uploads/:path*',
        destination: `${apiUrl}/static/uploads/:path*`,
      },
    ];
  },

  skipTrailingSlashRedirect: true,
};

export default nextConfig;
EOF

# Create custom headers for Amplify
cat > public/_headers << 'EOF'
/*
  X-Frame-Options: DENY
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin

/_next/static/*
  Cache-Control: public, max-age=31536000, immutable

*.js
  Cache-Control: public, max-age=86400
*.css
  Cache-Control: public, max-age=86400
*.png
  Cache-Control: public, max-age=3600
*.jpg
  Cache-Control: public, max-age=3600
*.svg
  Cache-Control: public, max-age=3600
*.webp
  Cache-Control: public, max-age=3600
EOF

# Create redirects for SPA routing
cat > public/_redirects << 'EOF'
# Handle client-side routing
/*    /index.html   200

# API proxying (optional - you can also handle this in Next.js config)
/api/*  https://your-api-domain.com/:splat  200
EOF

cd ..

# Create GitHub Actions workflow for AWS deployment
echo "🔄 Creating GitHub Actions workflow for AWS..."
mkdir -p .github/workflows
cat > .github/workflows/aws-deploy.yml << 'EOF'
name: Deploy to AWS Amplify

on:
  push:
    branches: [main, staging]
  pull_request:
    branches: [main]

jobs:
  deploy:
    runs-on: ubuntu-latest
    name: Deploy to AWS
    steps:
      - uses: actions/checkout@v4

      - name: Setup Node.js
        uses: actions/setup-node@v4
        with:
          node-version: '18'
          cache: 'npm'
          cache-dependency-path: 'frontend/package-lock.json'

      - name: Configure AWS credentials
        uses: aws-actions/configure-aws-credentials@v4
        with:
          aws-access-key-id: ${{ secrets.AWS_ACCESS_KEY_ID }}
          aws-secret-access-key: ${{ secrets.AWS_SECRET_ACCESS_KEY }}
          aws-region: us-east-1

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
          cp next.config.amplify.mjs next.config.mjs
          npm run build

      - name: Deploy to S3 and invalidate CloudFront
        run: |
          aws s3 sync frontend/out/ s3://${{ secrets.AWS_S3_BUCKET }} --delete
          aws cloudfront create-invalidation --distribution-id ${{ secrets.AWS_CLOUDFRONT_DISTRIBUTION_ID }} --paths "/*"
EOF

# Create CloudFormation template for infrastructure
cat > aws-infrastructure.yml << 'EOF'
AWSTemplateFormatVersion: '2010-09-09'
Description: 'Keystone Platform Frontend Infrastructure'

Parameters:
  DomainName:
    Type: String
    Description: 'Domain name for the website'
    Default: 'your-domain.com'

Resources:
  # S3 Bucket for hosting
  WebsiteBucket:
    Type: AWS::S3::Bucket
    Properties:
      BucketName: !Sub '${DomainName}-frontend'
      WebsiteConfiguration:
        IndexDocument: index.html
        ErrorDocument: error.html
      PublicAccessBlockConfiguration:
        BlockPublicAcls: false
        BlockPublicPolicy: false
        IgnorePublicAcls: false
        RestrictPublicBuckets: false

  # S3 Bucket Policy
  WebsiteBucketPolicy:
    Type: AWS::S3::BucketPolicy
    Properties:
      Bucket: !Ref WebsiteBucket
      PolicyDocument:
        Statement:
          - Sid: PublicReadGetObject
            Effect: Allow
            Principal: '*'
            Action: 's3:GetObject'
            Resource: !Sub '${WebsiteBucket}/*'

  # CloudFront Distribution
  CloudFrontDistribution:
    Type: AWS::CloudFront::Distribution
    Properties:
      DistributionConfig:
        Aliases:
          - !Ref DomainName
        DefaultCacheBehavior:
          TargetOriginId: !Sub '${DomainName}-S3-Origin'
          ViewerProtocolPolicy: redirect-to-https
          AllowedMethods:
            - GET
            - HEAD
            - OPTIONS
            - PUT
            - POST
            - PATCH
            - DELETE
          CachedMethods:
            - GET
            - HEAD
          Compress: true
          ForwardedValues:
            QueryString: false
            Cookies:
              Forward: none
        DefaultRootObject: index.html
        Enabled: true
        HttpVersion: http2
        Origins:
          - Id: !Sub '${DomainName}-S3-Origin'
            DomainName: !GetAtt WebsiteBucket.DomainName
            S3OriginConfig:
              OriginAccessIdentity: ''
        PriceClass: PriceClass_100
        CustomErrorResponses:
          - ErrorCode: 404
            ResponseCode: 200
            ResponsePagePath: /index.html
          - ErrorCode: 403
            ResponseCode: 200
            ResponsePagePath: /index.html

Outputs:
  BucketName:
    Description: 'S3 Bucket Name'
    Value: !Ref WebsiteBucket
    Export:
      Name: !Sub '${AWS::StackName}-BucketName'

  DistributionId:
    Description: 'CloudFront Distribution ID'
    Value: !Ref CloudFrontDistribution
    Export:
      Name: !Sub '${AWS::StackName}-DistributionId'

  WebsiteURL:
    Description: 'Website URL'
    Value: !Sub 'https://${CloudFrontDistribution.DomainName}'
    Export:
      Name: !Sub '${AWS::StackName}-WebsiteURL'
EOF

echo "✅ AWS migration setup complete!"
echo ""
echo "Next steps:"
echo "1. Deploy the CloudFormation stack:"
echo "   aws cloudformation create-stack --stack-name keystone-frontend --template-body file://aws-infrastructure.yml --parameters ParameterKey=DomainName,ParameterValue=your-domain.com"
echo ""
echo "2. Add these secrets to GitHub:"
echo "   - AWS_ACCESS_KEY_ID"
echo "   - AWS_SECRET_ACCESS_KEY"
echo "   - AWS_S3_BUCKET (from CloudFormation output)"
echo "   - AWS_CLOUDFRONT_DISTRIBUTION_ID (from CloudFormation output)"
echo ""
echo "3. Update your domain DNS to point to CloudFront"
echo "4. Push to GitHub to trigger deployment"
echo ""
echo "💰 Cost: ~$1-5/month for typical traffic"
