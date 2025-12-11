import { useState, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { ExecutionState } from '@/generated';
import { ExecutionEvent, updateStateFromEvent } from '@/types/execution';
import { fetchExecutionState } from '../api';
import { useRunWebSocket } from './index';

interface UseExecutionStateOptions {
  enabled?: boolean;
  onMessage?: (event: ExecutionEvent) => void;
}

interface UseExecutionStateResult {
  executionState: ExecutionState | null | undefined;
  isLoading: boolean;
  isConnected: boolean;
  isLive: boolean;
  error: Error | null;
}

/**
 * Hook to get real-time execution state for a running test.
 * Fetches initial state from API and subscribes to live updates via WebSocket.
 */
export function useExecutionState(
  runId: string | null,
  options: UseExecutionStateOptions = {}
): UseExecutionStateResult {
  const { enabled = true, onMessage } = options;
  const [liveState, setLiveState] = useState<ExecutionState | null>(null);

  // Fetch initial state from API
  const {
    data: initialState,
    isLoading,
    error
  } = useQuery({
    queryKey: ['execution-state', runId],
    queryFn: () => fetchExecutionState(runId!),
    enabled: enabled && !!runId,
    refetchOnWindowFocus: false, // We'll use WebSocket for updates
    staleTime: 1000 * 60, // 1 minute - the state is fresh for a while
  });

  // Subscribe to live updates via WebSocket
  const { connected: isConnected, data: wsData } = useRunWebSocket(enabled ? runId : null);

  // Process WebSocket messages
  useEffect(() => {
    if (!wsData) return;

    // Check if this is an execution event
    if (wsData.event && (wsData.event.startsWith('execution_') ||
        wsData.event.startsWith('step_'))) {
      const event = wsData as ExecutionEvent;

      // Update live state based on event
      setLiveState(prev => updateStateFromEvent(prev || initialState, event));

      // Call optional callback
      if (onMessage) {
        onMessage(event);
      }
    }
  }, [wsData, initialState, onMessage]);

  // Clear live state when run ID changes
  useEffect(() => {
    setLiveState(null);
  }, [runId]);

  // Merge initial state with live updates
  const executionState = liveState || initialState;

  return {
    executionState,
    isLoading,
    isConnected,
    isLive: !!liveState,
    error: error as Error | null
  };
}
