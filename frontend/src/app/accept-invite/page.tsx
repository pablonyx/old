'use client';

import { useEffect, useState, useCallback } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Button } from '@/shared/ui/button';
import { Card, CardContent, CardHeader } from '@/shared/ui/card';
import { useAcceptInvitation } from '@/features/invites/hooks';
import { BasicLoader } from '@/shared/ui/loader';

export default function AcceptInvitePage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get('token');
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const acceptMutation = useAcceptInvitation();

  const handleAccept = useCallback(async () => {
    if (!token) {
      setError('No invitation token provided');
      return;
    }

    setIsProcessing(true);
    setError(null);

    try {
      await acceptMutation.mutateAsync(token);
      // Redirect to dashboard after successful acceptance
      router.push('/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to accept invitation');
      setIsProcessing(false);
    }
  }, [token, acceptMutation, router]);

  useEffect(() => {
    if (token) {
      handleAccept();
    }
  }, [token, handleAccept]);

  if (!token) {
    return (
      <div className="container max-w-md mx-auto py-10">
        <Card>
          <CardHeader>
            <h2 className="text-xl font-semibold">Invalid Invitation</h2>
            <p className="text-sm text-muted-foreground">
              No invitation token was provided in the URL.
            </p>
          </CardHeader>
          <CardContent className="flex justify-center">
            <Button onClick={() => router.push('/')}>Return to Dashboard</Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="container max-w-md mx-auto py-10">
      <Card>
        <CardHeader>
          <h2 className="text-xl font-semibold">Accept Invitation</h2>
          <p className="text-sm text-muted-foreground">
            {isProcessing
              ? 'Processing your invitation...'
              : error
              ? 'There was a problem with your invitation'
              : 'Click the button below to join the organization'}
          </p>
        </CardHeader>
        <CardContent>
          {isProcessing ? (
            <div className="flex justify-center py-4">
              <BasicLoader size={32} color="hsl(var(--primary))" />
            </div>
          ) : error ? (
            <div className="space-y-4">
              <div className="p-4 bg-destructive/10 border border-destructive rounded-md text-destructive">
                {error}
              </div>
              <div className="flex justify-end">
                <Button onClick={() => router.push('/')}>Return to Dashboard</Button>
              </div>
            </div>
          ) : (
            <div className="flex justify-center">
              <Button onClick={handleAccept} size="lg">
                Accept Invitation
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
