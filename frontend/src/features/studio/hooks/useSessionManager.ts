'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { startWorker, stopWorker, assignProxyToSession } from '@/features/workers/api';
import { restartWorker } from '@/features/worker/api';
import type { WorkerMetadata } from '@/generated';

interface UseSessionManagerProps {
  startUrl?: string | null;
  rootUrl?: string;
  testSlug?: string;
  orgId?: number;
  enabled?: boolean;
}

export default function useSessionManager({
  startUrl,
  rootUrl,
  testSlug,
  orgId,
  enabled = true
}: UseSessionManagerProps) {
  const [session, setSession] = useState<WorkerMetadata | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(enabled);
  const [isRestarting, setIsRestarting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState<number>(0);
  const sessionIdRef = useRef<string | null>(null);
  const retryTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const hasInitializedRef = useRef<boolean>(false);
  const isInitializingRef = useRef<boolean>(false);

  const startSession = useCallback(async (_isRetry = false) => {
    if (!enabled) {
      return;
    }

    // Clear any pending retry
    if (retryTimeoutRef.current) {
      clearTimeout(retryTimeoutRef.current);
      retryTimeoutRef.current = null;
    }

    try {
      setIsLoading(true);
      setError(null);
      isInitializingRef.current = true;

      // Determine the URL to use - prefer startUrl, fallback to rootUrl
      const initialUrl = startUrl ?? rootUrl;

      // Call the workers API with all parameters
      const data = await startWorker({
        startUrl: initialUrl || undefined,
        testSlug: testSlug,
        orgId: orgId
      });

      setSession(data);
      sessionIdRef.current = data.sessionId;
      hasInitializedRef.current = true;

      // Check if this is a localhost URL and we need proxy assignment
      const isLocalUrl = initialUrl && (
        initialUrl.includes('localhost') ||
        initialUrl.includes('127.0.0.1') ||
        initialUrl.includes('.local')
      );

      if (isLocalUrl && data.sessionId) {
        try {
          await assignProxyToSession(data.sessionId);
        } catch (proxyError) {
          // Proxy assignment is optional - continue even if it fails
          console.warn('[Session Manager] Proxy assignment failed:', proxyError);
        }
      }
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Failed to start session';
      setError(errorMessage);
      console.error('Error starting session:', err);

      // Retry logic with exponential backoff
      const maxRetries = 3;
      if (retryCount < maxRetries && enabled) {
        const delay = Math.min(1000 * Math.pow(2, retryCount), 10000); // Max 10s delay

        setRetryCount(prev => prev + 1);
        retryTimeoutRef.current = setTimeout(() => {
          startSession(true);
        }, delay);
      } else if (retryCount >= maxRetries) {
        console.error('[SessionManager] Max retries reached, giving up');
        // Dispatch error event for UI to handle
        window.dispatchEvent(new CustomEvent('studio:provisioningFailed', {
          detail: {
            error: errorMessage,
            retryCount,
            sessionId: sessionIdRef.current
          }
        }));
      }
    } finally {
      setIsLoading(false);
      isInitializingRef.current = false;
    }
  }, [startUrl, rootUrl, testSlug, orgId, enabled, retryCount]);

  const restart = useCallback(async (url: string) => {
    if (!session?.sessionId) {
      console.error('[SessionManager] No session to restart');
      return;
    }

    setIsRestarting(true);

    try {
      // Just call the restart endpoint - it will handle everything
      const response = await restartWorker(url);
      const data = response.data;
      setSession(data);
    } catch (error) {
      console.error('[SessionManager] Failed to restart session:', error);
      throw error;
    } finally {
      setIsRestarting(false);
    }
  }, [session]);

  // Create session on mount when enabled
  useEffect(() => {
    if (enabled && !session) {
      if (hasInitializedRef.current || isInitializingRef.current) {
        return;
      }
      // Reset retry count when starting fresh
      setRetryCount(0);
      startSession();
    }
  }, [enabled, startSession, session]);  // Include session to prevent re-start if already started

  // Public start method that resets retry count
  const start = useCallback(() => {
    if (isInitializingRef.current) {
      return;
    }
    setRetryCount(0);
    hasInitializedRef.current = false; // Allow re-initialization on manual start
    startSession();
  }, [startSession]);

  // Separate cleanup effect that runs only on unmount
  useEffect(() => {
    return () => {
      // Clear any pending retries
      if (retryTimeoutRef.current) {
        clearTimeout(retryTimeoutRef.current);
      }
      // Reset initialization flags
      hasInitializedRef.current = false;
      isInitializingRef.current = false;
      // Use the ref to get the current session ID
      const currentSessionId = sessionIdRef.current;
      if (currentSessionId && enabled) {
        stopWorker(currentSessionId).catch(err => {
          console.error('Error cleaning up session on unmount:', err);
        });
      }
    };
  }, [enabled]);  // Include enabled to satisfy ESLint

  /* return fresh object whenever `session` updates */
  return {
    session,
    isLoading,
    isRestarting,
    error,
    retryCount,
    start,
    restart,
  };
}
