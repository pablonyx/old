import { withSentryConfig } from '@sentry/nextjs';

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  transpilePackages: ["lucide-react"],
  // Use server-rendering mode (not static export)
  output: 'standalone',
  env: {
    // Default to localhost:3000 if not set
    NEXT_PUBLIC_LANDING_URL: process.env.NEXT_PUBLIC_LANDING_URL || 'http://localhost:3000/login'
  },
  images: {
    domains: ['workoscdn.com', 'googleusercontent.com', 'google.com', 'app.wordware.ai', 'i0.wp.com', 's3.amazonaws.com', '*.s3.amazonaws.com', '*.s3.*.amazonaws.com'], // Simple approach for compatibility
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'workoscdn.com',
        port: '',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'google.com',
        port: '',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'www.google.com',
        port: '',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 's3.example.com',
        port: '',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'app.wordware.ai',
        port: '',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'i0.wp.com',
        port: '',
        pathname: '/**',
      },
      {
        protocol: new URL(process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:8000').protocol.replace(':', ''),
        hostname: new URL(process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:8000').hostname,
        port: new URL(process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:8000').port || '',
        pathname: '/static/uploads/**',
      },
      {
        protocol: 'https',
        hostname: '*.s3.amazonaws.com',
        port: '',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: '*.s3.*.amazonaws.com',
        port: '',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 's3.amazonaws.com',
        port: '',
        pathname: '/**',
      },
    ],
  },
  async rewrites() {
    // Use environment variable for API URL with fallback to localhost
    const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';
    //  || 'https://api.withkeystone.com';

    return [

      {
        source: '/api/v1/:path*',
        destination: `${apiUrl}/api/v1/:path*`, // Proxy to Backend, preserve /api prefix
      },
      {
        source: '/api/:path*',
        destination: `${apiUrl}/:path*`, // Proxy to Backend, preserve /api prefix
      },
      {
        source: '/health',
        destination: `${apiUrl}/health`, // Proxy health check
      },
      {
        source: '/session',
        destination: `${apiUrl}/session`, // Proxy session endpoint
      },
      {
        source: '/login',
        destination: `${apiUrl}/login`, // Proxy login
      },
      {
        source: '/callback',
        destination: `${apiUrl}/callback`, // Proxy callback
      },
      {
        source: '/logout',
        destination: `${apiUrl}/logout`, // Proxy logout
      },
      {
        source: '/me',
        destination: `${apiUrl}/me`, // Proxy /me endpoint
      },
      // PostHog rewrites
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
  // This is required to support PostHog trailing slash API requests
  skipTrailingSlashRedirect: true,
};

// Wrap with Sentry config
export default withSentryConfig(nextConfig, {
  // For all available options, see:
  // https://github.com/getsentry/sentry-webpack-plugin#options

  org: process.env.SENTRY_ORG || "keystone-ya",
  project: process.env.SENTRY_PROJECT || "javascript-nextjs",

  // Only print logs for uploading source maps in CI
  silent: !process.env.CI,

  // For all available options, see:
  // https://docs.sentry.io/platforms/javascript/guides/nextjs/manual-setup/

  // Upload a larger set of source maps for prettier stack traces (increases build time)
  widenClientFileUpload: true,

  // Automatically annotate React components to show their full name in breadcrumbs and session replay
  reactComponentAnnotation: {
    enabled: true,
  },

  // Route browser requests to Sentry through a Next.js rewrite to circumvent ad-blockers.
  // This can increase your server load as well as your hosting bill.
  // Note: Check that the configured route will not match with your Next.js middleware, otherwise reporting of client-
  // side errors will fail.
  tunnelRoute: "/monitoring",

  // Hides source maps from generated client bundles
  hideSourceMaps: true,

  // Automatically tree-shake Sentry logger statements to reduce bundle size
  disableLogger: true,

  // Enables automatic instrumentation of Vercel Cron Monitors. (Does not yet work with App Router route handlers.)
  // See the following for more information:
  // https://docs.sentry.io/product/crons/
  // https://vercel.com/docs/cron-jobs
  automaticVercelMonitors: true,
});
