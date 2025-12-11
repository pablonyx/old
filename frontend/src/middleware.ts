import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

// Define all valid routes in the application
const VALID_ROUTES = [
  '/',
  '/accept-invite',
  '/api-keys',
  '/cli-auth',
  '/device',
  '/files',
  '/login',
  '/modules',
  '/notifications',
  '/results',
  '/scenario-tables',
  '/schedules',
  '/settings',
  '/studio',
  '/suites',
  '/qa',
  '/debug-posthog'
];

// Define routes that have dynamic segments
const DYNAMIC_ROUTES = [
  '/results/runs/[runId]',
  '/results/runs/[runId]/debug',
  '/results/runs/[runId]/replay',
  '/tests/[slug]',
  '/results/suite-runs/[id]',
  '/results/suites/[suiteId]',
  '/results/suites/[suiteId]/runs/[suiteRunId]',
  '/results/test-runs/[id]',
  '/results/test-runs/[id]/debug',
  '/results/test-runs/[id]/replay',
  '/scenario-tables/[id]',
  '/settings/members',
  '/settings/organization',
  '/settings/organization/new',
  '/settings/user',
  '/settings/variables',
  '/studio/[slug]',
  '/qa/suites/[slug]',
  '/suites/[slug]',
  '/qa/bugs/[bugId]',
  '/qa/video-bugs/[bugId]',
];

function isValidRoute(pathname: string): boolean {
  // Check exact matches first
  if (VALID_ROUTES.includes(pathname)) {
    return true;
  }

  // Check dynamic routes
  for (const route of DYNAMIC_ROUTES) {
    // Convert dynamic route pattern to regex
    const pattern = route.replace(/\[([^\]]+)\]/g, '[^/]+');
    const regex = new RegExp(`^${pattern}$`);
    if (regex.test(pathname)) {
      return true;
    }
  }

  // Check if it's an API route
  if (pathname.startsWith('/api/')) {
    return true;
  }

  // Check if it's a static file or Next.js internal route
  if (
    pathname.startsWith('/_next/') ||
    pathname.startsWith('/static/') ||
    pathname.includes('.') // Has file extension
  ) {
    return true;
  }

  return false;
}

export function middleware(request: NextRequest) {
  const path = request.nextUrl.pathname;

  // Handle replay URLs - redirect old format to new
  if (path.startsWith('/results/runs/') && path.includes('/replay')) {
    const runId = path.split('/')[3]; // Extract runId from /results/runs/{runId}/replay
    return NextResponse.redirect(
      new URL(`/results/test-runs/${runId}/replay`, request.url)
    );
  }

  // Handle debug URLs - redirect old format to new
  if (path.startsWith('/results/runs/') && path.includes('/debug')) {
    const runId = path.split('/')[3]; // Extract runId from /results/runs/{runId}/debug
    return NextResponse.redirect(
      new URL(`/results/test-runs/${runId}/debug`, request.url)
    );
  }

  // Redirect old test run URLs to new structure
  if (path.startsWith('/results/runs/')) {
    const runId = path.split('/').pop();
    return NextResponse.redirect(
      new URL(`/results/test-runs/${runId}`, request.url)
    );
  }

  // Redirect old suite run URLs to new structure
  const suiteRunMatch = path.match(/\/results\/suites\/\d+\/runs\/(.+)/);
  if (suiteRunMatch && suiteRunMatch[1]) {
    const runId = suiteRunMatch[1];
    return NextResponse.redirect(
      new URL(`/results/suite-runs/${runId}`, request.url)
    );
  }

  // Check if the route is valid, if not redirect to /suites
  if (!isValidRoute(path)) {
    return NextResponse.redirect(new URL('/suites', request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     */
    '/((?!_next/static|_next/image|favicon.ico).*)',
  ],
};
