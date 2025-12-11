import { useQuery } from '@tanstack/react-query';
import { useState, useEffect, useCallback } from 'react';
import {
  fetchRun,
  getRunWebSocketUrl,
  fetchReplayManifest,
  fetchNetworkData,
  fetchConsoleLogs
} from '../api';
import { TestRunDetails } from '../models';

// Hook for fetching a run
export const useRun = (runId: string, options = { enabled: true }) => {
  return useQuery({
    queryKey: ['run', runId],
    queryFn: () => fetchRun(runId),
    enabled: !!runId && options.enabled,
    refetchInterval: (query) => {
      // Auto-refetch for in-progress runs
      const data = query.state.data as TestRunDetails | undefined;
      return data && ['running', 'pending', 'queued'].includes(data.status)
        ? 5000 // Every 5 seconds
        : false; // Don't auto-refresh for completed runs
    }
  });
};

// Hook for WebSocket connection to a run
export const useRunWebSocket = (runId: string | null) => {
  const [connected, setConnected] = useState(false);
  const [data, setData] = useState<any | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!runId) return;

    const wsUrl = getRunWebSocketUrl(runId);
    const ws = new WebSocket(wsUrl);

    ws.onopen = () => {
      setConnected(true);
      setError(null);
    };

    ws.onmessage = (event) => {
      try {
        const message = JSON.parse(event.data);
        setData(message);
      } catch (err) {
        console.error('Error parsing WebSocket message:', err);
      }
    };

    ws.onerror = (event) => {
      console.error('WebSocket error:', event);
      setError('Error connecting to WebSocket');
      setConnected(false);
    };

    ws.onclose = () => {
      setConnected(false);
    };

    return () => {
      ws.close();
    };
  }, [runId]);

  const send = useCallback((message: any) => {
    if (!runId) return;

    const wsUrl = getRunWebSocketUrl(runId);
    const ws = new WebSocket(wsUrl);

    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(message));
    } else {
      console.error('WebSocket not open');
    }
  }, [runId]);

  return { connected, data, error, send };
};

// ============= REPLAY HOOKS =============

// Hook for fetching replay manifest with step metadata
export const useReplayManifest = (runId: string, options = { enabled: true }) => {
  return useQuery({
    queryKey: ['replay', 'manifest', runId],
    queryFn: () => fetchReplayManifest(runId),
    enabled: !!runId && options.enabled,
    staleTime: 5 * 60 * 1000, // 5 minutes - replay data doesn't change
    gcTime: 10 * 60 * 1000, // 10 minutes
  });
};

// Hook for fetching HAR network data
export const useNetworkData = (runId: string, options = { enabled: true }) => {
  return useQuery({
    queryKey: ['replay', 'network', runId],
    queryFn: () => fetchNetworkData(runId),
    enabled: !!runId && options.enabled,
    staleTime: 5 * 60 * 1000, // 5 minutes
    gcTime: 10 * 60 * 1000, // 10 minutes
  });
};

// Hook for fetching console logs
export const useConsoleLogs = (runId: string, options = { enabled: true }) => {
  return useQuery({
    queryKey: ['replay', 'console', runId],
    queryFn: () => fetchConsoleLogs(runId),
    enabled: !!runId && options.enabled,
    staleTime: 5 * 60 * 1000, // 5 minutes
    gcTime: 10 * 60 * 1000, // 10 minutes
  });
};

// Combined hook that checks if replay data is available
export const useReplayData = (runId: string) => {
  const manifest = useReplayManifest(runId, { enabled: !!runId });

  return {
    ...manifest,
    hasReplayData: !!manifest.data && manifest.data.stepsCount > 0,
  };
};

// Hook for polling run data with replay availability check
export const usePollRun = (runId: string) => {
  return useQuery({
    queryKey: ['run', runId],
    queryFn: () => fetchRun(runId),
    enabled: !!runId,
    refetchInterval: (query) => {
      // Auto-refetch for in-progress runs
      const data = query.state.data;
      if (!data) return false;

      const isRunning = ['running', 'pending', 'queued'].includes(data.status);
      return isRunning ? 5000 : false; // Every 5 seconds for running runs
    }
  });
};

/**
 * Example of how hooks will be refactored to use generated types:
 *
 * ```ts
 * import { useQuery } from "@tanstack/react-query";
 * import { Configuration, RunsApi, type RunsApiListRunsRequest } from "@/generated";
 * import { http } from "@shared/api";
 *
 * const api = new RunsApi(new Configuration({ basePath: http.defaults.baseURL }), undefined, http);
 *
 * // API function
 * export const fetchRuns = (params: RunsApiListRunsRequest) => api.listRuns(params);
 *
 * // Hook
 * export const useRuns = (params: RunsApiListRunsRequest) =>
 *   useQuery({ queryKey: ["runs", params], queryFn: () => fetchRuns(params) });
 * ```
 */

export * from './useRunEvents';
export * from './useFramePlayback';
export * from './useRunDebugData';
export * from './useNLExecutionWebSocket';
