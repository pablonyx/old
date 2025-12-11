'use client';

import { useState, useEffect } from 'react';
import { useSession } from '@/features/default';
import { useSearchParams, useRouter } from 'next/navigation';
import { Input } from '@/shared/ui/input';
import { Button } from '@/shared/ui/button';
import { BasicLoader } from '@/shared/ui/loader';

export default function DeviceAuthPage() {
  const { data: session, isLoading } = useSession();
  const searchParams = useSearchParams();
  const router = useRouter();
  const [userCode, setUserCode] = useState('');
  const [status, setStatus] = useState<'input' | 'verifying' | 'success' | 'error'>('input');
  const [error, setError] = useState<string>('');

  // Pre-fill code if provided in URL
  const codeParam = searchParams.get('code');

  useEffect(() => {
    if (codeParam) {
      setUserCode(codeParam);
    }
  }, [codeParam]);

  useEffect(() => {
    if (isLoading) {
      return; // Wait for session to load
    }

    if (!session || !session.authenticated) {
      // Redirect to login, preserving the device code
      const redirectUrl = encodeURIComponent(`/device${codeParam ? `?code=${codeParam}` : ''}`);
      router.push(`/login?redirect=${redirectUrl}`);
    }
  }, [session, codeParam, router, isLoading]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();

    if (!userCode.trim()) {
      setError('Please enter a code');
      return;
    }

    setStatus('verifying');
    setError('');

    try {
      const response = await fetch('/api/v1/cli/device/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ code: userCode.toUpperCase() })
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.detail || 'Invalid code');
      }

      setStatus('success');
    } catch (error) {
      setStatus('error');
      setError(error instanceof Error ? error.message : 'Verification failed');
    }
  }

  if (isLoading || !session || !session.authenticated) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <BasicLoader />
      </div>
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background">
      <div className="w-full max-w-md p-8 space-y-6">
        <div className="text-center space-y-2">
          <h1 className="text-3xl font-bold">Connect Your CLI</h1>
          <p className="text-muted-foreground">
            Enter the code shown in your terminal to authenticate the Keystone CLI
          </p>
        </div>

        {status === 'input' && (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <Input
                type="text"
                placeholder="XXXX-XXXX"
                value={userCode}
                onChange={(e) => setUserCode(e.target.value.toUpperCase())}
                className="text-center text-2xl font-mono tracking-widest"
                maxLength={9}
                autoFocus
              />
              {error && (
                <p className="mt-2 text-sm text-red-600">{error}</p>
              )}
            </div>
            <Button type="submit" className="w-full" size="lg">
              Verify Code
            </Button>
          </form>
        )}

        {status === 'verifying' && (
          <div className="text-center space-y-4">
            <BasicLoader className="mx-auto" />
            <p className="text-muted-foreground">Verifying code...</p>
          </div>
        )}

        {status === 'success' && (
          <div className="text-center space-y-4">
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
            <div className="space-y-2">
              <h2 className="text-2xl font-semibold">Success!</h2>
              <p className="text-muted-foreground">
                Your CLI has been authenticated. You can close this window and return to your terminal.
              </p>
            </div>
          </div>
        )}

        {status === 'error' && (
          <div className="text-center space-y-4">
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
            <div className="space-y-2">
              <h2 className="text-2xl font-semibold">Verification Failed</h2>
              <p className="text-muted-foreground">{error}</p>
            </div>
            <Button onClick={() => setStatus('input')} className="mt-4">
              Try Again
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
