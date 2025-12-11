'use client';

import { useState, useEffect } from 'react';
import {
  Credenza,
  CredenzaContent,
  CredenzaHeader,
  CredenzaTitle,
  CredenzaDescription,
  CredenzaFooter,
} from '@shared/ui/credenza';
import { Button } from '@shared/ui/button';
import { Input } from '@shared/ui/input';
import { Label } from '@shared/ui/label';
import { Alert, AlertDescription } from '@shared/ui/alert';
import { GitBranch, Globe, AlertCircle, CheckCircle2, Loader2 } from 'lucide-react';
import { validateAndFormatUrl } from '@/shared/utils/url';
import { useProxyCheck } from '../hooks/useProxyCheck';
import { useLocalRunner } from '../hooks/useLocalRunner';

interface DevBranchUrlModalProps {
  isOpen: boolean;
  testName: string;
  defaultUrl?: string;
  onSubmit: (url: string) => void;
  onOpenChange?: (open: boolean) => void;
}

export function DevBranchUrlModal({
  isOpen,
  testName,
  defaultUrl = 'http://localhost:3000',
  onSubmit,
  onOpenChange,
}: DevBranchUrlModalProps) {
  const [url, setUrl] = useState(defaultUrl);
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const proxyStatus = useProxyCheck();
  const { status: localRunnerStatus, checking: localRunnerChecking } = useLocalRunner();

  // Determine connection status
  const connectionAvailable = localRunnerStatus.available || proxyStatus.available;
  const isChecking = proxyStatus.checking || localRunnerChecking;

  // Show error modal if no connection after checking is complete
  useEffect(() => {
    if (!isChecking && !connectionAvailable && isOpen) {
      window.dispatchEvent(new CustomEvent('studio:showError', {
        detail: {
          title: 'No Local Connection Found',
          message: 'Cannot connect to local development environment. Please start your Keystone CLI to run dev branch tests.',
          steps: ['Run: npx @keystone-app/cli start']
        }
      }));
    }
  }, [isChecking, connectionAvailable, isOpen]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!url.trim()) {
      setError('Please enter a URL');
      return;
    }

    const validated = validateAndFormatUrl(url);
    if (!validated) {
      setError('Please enter a valid URL');
      return;
    }

    // Check if we have a connection
    if (!connectionAvailable) {
      window.dispatchEvent(new CustomEvent('studio:showError', {
        detail: {
          title: 'Connection Required',
          message: 'Please start your Keystone CLI before continuing.',
          steps: ['A local connection is required for dev branch tests.']
        }
      }));
      return;
    }

    setIsSubmitting(true);

    // Submit the URL
    onSubmit(validated);

    // Reset submitting state after a brief delay
    setTimeout(() => {
      setIsSubmitting(false);
    }, 100);
  };

  return (
    <Credenza open={isOpen} onOpenChange={onOpenChange || (() => {})}>
      <CredenzaContent className="p-6 bg-white sm:max-w-lg">
        <form onSubmit={handleSubmit}>
          <CredenzaHeader>
            <div className="flex items-center gap-2">
              <GitBranch className="h-5 w-5 text-blue-600" />
              <CredenzaTitle>Development Branch Test</CredenzaTitle>
            </div>
            <CredenzaDescription>
              This is a development branch test. Please set the URL for your local development environment to continue.
            </CredenzaDescription>
          </CredenzaHeader>

          <div className="mt-6 space-y-4">
            <Alert className="border-blue-200 bg-blue-50">
              <GitBranch className="h-4 w-4 text-blue-600" />
              <AlertDescription className="text-sm">
                <strong>Test:</strong> {testName}
                <br />
                <span className="text-gray-600">
                  This URL will only be used for this session. The test&apos;s production URL remains unchanged.
                </span>
              </AlertDescription>
            </Alert>

            {/* Connection Status */}
            <div className="space-y-2">
              <Label>Connection Status</Label>
              <div className="flex items-center gap-2 text-sm">
                {isChecking ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
                    <span className="text-gray-600">Checking local connection...</span>
                  </>
                ) : connectionAvailable ? (
                  <>
                    <CheckCircle2 className="h-4 w-4 text-green-600" />
                    <span className="text-green-600">
                      {localRunnerStatus.available ? 'Local CLI connected' : 'Proxy connection available'}
                    </span>
                  </>
                ) : (
                  <>
                    <AlertCircle className="h-4 w-4 text-red-600" />
                    <span className="text-red-600">No local connection detected</span>
                  </>
                )}
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="local-url">Local Development URL</Label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 flex items-center pl-3 pointer-events-none">
                  <Globe size={16} className="text-neutral-400" />
                </div>
                <Input
                  id="local-url"
                  type="text"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="http://localhost:3000"
                  className="pl-10"
                  autoFocus
                  disabled={isSubmitting || !connectionAvailable}
                />
              </div>
              {error && <p className="text-sm text-red-500">{error}</p>}
              <p className="text-xs text-neutral-500">
                Enter the URL where your development server is running.
              </p>
            </div>

            {!connectionAvailable && !isChecking && (
              <Alert className="border-amber-200 bg-amber-50">
                <AlertCircle className="h-4 w-4 text-amber-600" />
                <AlertDescription className="text-sm text-amber-800">
                  Please start your Keystone CLI to run local tests:
                  <pre className="mt-2 font-mono text-xs bg-amber-100 p-2 rounded">
                    npx @keystone-app/cli start
                  </pre>
                </AlertDescription>
              </Alert>
            )}
          </div>

          <CredenzaFooter className="mt-6">
            <Button
              type="submit"
              className="w-full"
              disabled={isSubmitting || !connectionAvailable}
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Setting up...
                </>
              ) : (
                'Continue to Studio'
              )}
            </Button>
          </CredenzaFooter>
        </form>
      </CredenzaContent>
    </Credenza>
  );
}
