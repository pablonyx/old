'use client';

import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from './dialog';
import { Button } from './button';
import { AlertCircle } from 'lucide-react';

interface ErrorDetails {
  title: string;
  message: string;
  steps?: string[];
  retryAction?: () => void;
}

export function useErrorModal() {
  const [error, setError] = useState<ErrorDetails | null>(null);

  useEffect(() => {
    const handleShowError = (e: CustomEvent) => {
      setError(e.detail);
    };

    window.addEventListener('studio:showError', handleShowError as EventListener);
    return () => {
      window.removeEventListener('studio:showError', handleShowError as EventListener);
    };
  }, []);

  const ErrorModal = () => {
    if (!error) return null;

    return (
      <Dialog open={!!error} onOpenChange={(open) => !open && setError(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-red-600">
              <AlertCircle className="h-5 w-5" />
              {error.title}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <p className="text-sm text-gray-700">{error.message}</p>
            {error.steps && error.steps.length > 0 && (
              <div className="bg-red-50 p-3 rounded-md border border-red-200">
                <p className="text-xs font-medium text-red-800 mb-2">Affected Steps:</p>
                <ul className="text-xs text-red-700 space-y-1">
                  {error.steps.map((stepId) => (
                    <li key={stepId} className="truncate">• {stepId}</li>
                  ))}
                </ul>
              </div>
            )}
            <div className="flex justify-end gap-2">
              {error.retryAction && (
                <Button
                  variant="outline"
                  onClick={() => {
                    error.retryAction!();
                    setError(null);
                  }}
                >
                  Retry
                </Button>
              )}
              <Button onClick={() => setError(null)}>
                OK
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    );
  };

  return { ErrorModal };
}
