'use client';

import { useState, useEffect, useCallback } from 'react';
import type { WorkerMetadata } from '@/generated';

interface UseLocalSessionManagerProps {
  startUrl: string;
  enabled?: boolean;
}

export default function useLocalSessionManager({ startUrl, enabled = true }: UseLocalSessionManagerProps) {
  // For local mode, we create a minimal session without Docker containers
  const [session, setSession] = useState<WorkerMetadata | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isRestarting, setIsRestarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retryCount] = useState<number>(0); // For consistency with useSessionManager, but local doesn't retry

  const startSession = useCallback(async () => {
    if (!enabled || !startUrl) return;

    try {
      setIsLoading(true);
      setError(null);

      // Check if local runner is available
      const healthCheck = await fetch('http://localhost:9223/health');
      if (!healthCheck.ok) {
        throw new Error('Local runner not available');
      }

      // Generate a unique session ID for local mode
      const sessionId = `local-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;

      // Create a minimal session object that matches WorkerMetadata structure
      const localSession: WorkerMetadata = {
        sessionId: sessionId,
        container_id: 'local-cli',  // Indicate this is a local CLI session
        task_arn: 'local',
        devToolsUrl: 'http://localhost:9223',
      };

      // Notify local runner to start this session
      const startResponse = await fetch(`http://localhost:9223/session/${sessionId}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        }
      });

      if (!startResponse.ok) {
        const errorText = await startResponse.text();
        throw new Error(`Failed to start local runner session: ${errorText}`);
      }

      // Add a longer delay to ensure the local runner connects to the backend control channel
      await new Promise(resolve => setTimeout(resolve, 2000));

      setSession(localSession);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start session');
      console.error('Error starting session:', err);
    } finally {
      setIsLoading(false);
    }
  }, [startUrl, enabled]);

  const restart = useCallback(async (url: string) => {
    if (!enabled) {
      return;
    }

    try {
      setIsRestarting(true);
      setError(null);

      /* -----------------------------------------------------------
       * 1. Fully close the previous browser context so storage is
       *    wiped.  The CLI exposes DELETE /session/:id for this.
       * --------------------------------------------------------- */
      if (session?.sessionId) {
        try {
          await fetch(`http://localhost:9223/session/${session.sessionId}`, {
            method: 'DELETE',
          });
        } catch (err) {
          console.warn('[LocalSessionManager] Failed to stop old session:', err);
        }
      }

      // Reset local state before starting a brand-new session
      setSession(null);

      // Small delay to ensure clean state reset
      await new Promise(resolve => setTimeout(resolve, 500));

      // Generate a new session ID
      const sessionId = `local-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;

      // Create a new session object
      const localSession: WorkerMetadata = {
        sessionId: sessionId,
        container_id: 'local-cli',
        task_arn: 'local',
        devToolsUrl: 'http://localhost:9223',
      };

      // Notify local runner about the new session
      const startResponse = await fetch(`http://localhost:9223/session/${sessionId}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ url })
      });

      if (!startResponse.ok) {
        const errorText = await startResponse.text();
        throw new Error(`Failed to restart local runner session: ${errorText}`);
      }

      // Wait for connection
      await new Promise(resolve => setTimeout(resolve, 2000));

      setSession(localSession);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to restart session');
      console.error('Error restarting local session:', err);
    } finally {
      setIsRestarting(false);
    }
  }, [enabled, session?.sessionId]);

  useEffect(() => {
    if (enabled) {
      startSession();
    }
  }, [startSession, enabled]);

  return {
    session,
    isLoading,
    isRestarting,
    error,
    retryCount,
    start: startSession,  // Use consistent naming with useSessionManager
    restart
  };
}
