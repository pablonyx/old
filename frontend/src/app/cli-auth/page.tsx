'use client';

import { useEffect, useState, useCallback } from 'react';
import { useSession } from '@/features/default';
import { useSearchParams, useRouter } from 'next/navigation';
import { BasicLoader } from '@/shared/ui/loader';

export default function CLIAuthPage() {
  const { data: session, isLoading } = useSession();
  const searchParams = useSearchParams();
  const router = useRouter();
  const [status, setStatus] = useState<'checking' | 'authenticating' | 'success' | 'error'>('checking');
  const [error, setError] = useState<string>('');

  const state = searchParams.get('state');
  const verifier = searchParams.get('verifier');

  const authenticateCLI = useCallback(async () => {
    if (!state) return;

    setStatus('authenticating');

    try {
      // Generate a random code for this auth attempt
      const code = crypto.randomUUID();

      // Use the verifier from URL params, or generate a proper one as fallback
      const codeVerifier = verifier || crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '');

      // Exchange session for CLI tokens
      const response = await fetch('/api/v1/cli/auth/callback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          state,
          code,
          code_verifier: codeVerifier
        })
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || `Authentication failed: ${response.status}`);
      }

      setStatus('success');
    } catch (err) {
      console.error('[CLI Auth] Authentication error:', err);
      setStatus('error');
      setError(err instanceof Error ? err.message : 'Authentication failed');
    }
  }, [state, verifier]);

  useEffect(() => {
    if (!state) {
      setStatus('error');
      setError('Missing state parameter');
      return;
    }

    if (isLoading) {
      return; // Wait for session to load
    }

    if (!session?.user?.id) {
      // Redirect to login, preserving the CLI auth state and verifier
      const params = new URLSearchParams({ state });
      if (verifier) params.append('verifier', verifier);
      const redirectUrl = encodeURIComponent(`/cli-auth?${params.toString()}`);
      router.push(`/login?redirect=${redirectUrl}`);
      return;
    }

    // If we have a session, authenticate the CLI
    authenticateCLI();
  }, [session, state, router, isLoading, authenticateCLI, verifier]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background">
      <div className="text-center space-y-4 p-8 max-w-md">
        {status === 'checking' && (
          <>
            <BasicLoader className="mx-auto" />
            <h1 className="text-2xl font-semibold">Checking authentication...</h1>
            <p className="text-muted-foreground">
              Please wait while we verify your session.
            </p>
          </>
        )}

        {status === 'authenticating' && (
          <>
            <BasicLoader className="mx-auto" />
            <h1 className="text-2xl font-semibold">Authenticating CLI...</h1>
            <p className="text-muted-foreground">
              Generating secure tokens for your CLI session.
            </p>
          </>
        )}

        {status === 'success' && (
          <>
            <div className="mx-auto w-16 h-16 bg-green-100 rounded-full flex items-center justify-center">
              <svg
                className="w-8 h-8 text-green-600"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M5 13l4 4L19 7"
                />
              </svg>
            </div>
            <h1 className="text-2xl font-semibold">Authentication successful!</h1>
            <p className="text-muted-foreground">
              You can close this window and return to your terminal.
            </p>
          </>
        )}

        {status === 'error' && (
          <>
            <div className="mx-auto w-16 h-16 bg-red-100 rounded-full flex items-center justify-center">
              <svg
                className="w-8 h-8 text-red-600"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M6 18L18 6M6 6l12 12"
                />
              </svg>
            </div>
            <h1 className="text-2xl font-semibold">Authentication failed</h1>
            <p className="text-muted-foreground">
              {error || 'Please try again or contact support.'}
            </p>
            <button
              onClick={() => window.close()}
              className="mt-4 px-4 py-2 bg-primary text-primary-foreground rounded-md hover:bg-primary/90"
            >
              Close Window
            </button>
          </>
        )}
      </div>
    </div>
  );
}
