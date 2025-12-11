'use client';

import { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useSessionCtx } from '@/shared/context/session-context';
import { BasicLoader } from '@/shared/ui/loader';

// A list of public paths that don't require authentication
const PUBLIC_PATHS = ['/login', '/register', '/forgot-password', '/accept-invite', '/cli-auth'];

interface AuthGuardProps {
  children: React.ReactNode;
}

export const AuthGuard: React.FC<AuthGuardProps> = ({ children }) => {
  const { user, isLoading, isUnauthenticated } = useSessionCtx();
  const router = useRouter();
  const pathname = usePathname() || '';

  const isPublicPath = PUBLIC_PATHS.some(path => pathname.startsWith(path));

  useEffect(() => {
    // Skip redirection during initial load
    if (isLoading) return;

    // Handle public paths
    if (isPublicPath) {
      // If authenticated user tries to access login, redirect to home
      if (user?.id && pathname === '/login') {
        router.replace('/');
      }
      return;
    }

    // Handle protected routes
    if (isUnauthenticated) {
      const returnUrl = encodeURIComponent(pathname + window.location.search);
      router.replace(`/login?returnTo=${returnUrl}`);
    }
  }, [isLoading, isUnauthenticated, user, pathname, router, isPublicPath]);

  // For public routes, render children immediately
  if (isPublicPath) {
    return <>{children}</>;
  }

  // Show loading state
  if (isLoading) {
    return (
      <div className="flex h-screen items-center justify-center">
        <BasicLoader size={32} color="#111827" />
        <p className="ml-4">Loading session...</p>
      </div>
    );
  }

  // For protected routes, only render when authenticated
  return isUnauthenticated ? null : <>{children}</>;
};
