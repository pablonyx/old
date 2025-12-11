import { useEffect, useRef, useState, useCallback } from 'react';
import { buildWsUrl } from '@/shared/utils/utils';

interface TestGenCallbacks {
  onAgentAction?: (action: any) => void;
  onExplorationAction?: (action: any) => void;
  onAgentReasoning?: (text: string) => void;
  onAgentThinking?: (data: any) => void;
  onRunnerStatus?: (status: any) => void;
  onClarificationNeeded?: (request: any) => void;
  onError?: (error: string) => void;
  onComplete?: (data: any) => void;
  onIterationStart?: (data: any) => void;
  onIterationComplete?: (data: any) => void;
}

export function useTestGenWebSocket(
  jobId: string | null,
  callbacks: TestGenCallbacks
) {
  const [isConnected, setIsConnected] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const isConnectingRef = useRef(false);
  const heartbeatIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const currentJobIdRef = useRef<string | null>(null);

  // IMPORTANT: Store callbacks in a ref to avoid stale closures
  // This is the key fix!
  const callbacksRef = useRef(callbacks);
  useEffect(() => {
    callbacksRef.current = callbacks;
  }, [callbacks]);

  const sendMessage = useCallback((data: any) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(data));
    }
  }, []);

  useEffect(() => {
    if (!jobId) return;

    // Skip if we're already connected to this job ID
    if (currentJobIdRef.current === jobId &&
        wsRef.current &&
        (wsRef.current.readyState === WebSocket.OPEN ||
         wsRef.current.readyState === WebSocket.CONNECTING)) {
      return;
    }

    // Clean up any existing connection if job ID changes
    if (currentJobIdRef.current !== jobId && wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }

    currentJobIdRef.current = jobId;

    const connectWebSocket = () => {
      // Prevent multiple simultaneous connection attempts
      if (isConnectingRef.current || wsRef.current?.readyState === WebSocket.CONNECTING) {
        return;
      }

      isConnectingRef.current = true;
      const wsUrl = buildWsUrl(`/api/v1/ws/ai/test-gen/${jobId}`);

      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        setIsConnected(true);
        isConnectingRef.current = false;

        // Start heartbeat to keep connection alive
        heartbeatIntervalRef.current = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping' }));
          }
        }, 30000); // Send ping every 30 seconds
      };

      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);

          // Handle pong responses silently
          if (data.type === 'pong') {
            return;
          }

          // Handle server connection confirmation
          if (data.event === 'connected') {
            return;
          }

          // Use callbacksRef.current to get the latest callbacks
          const cbs = callbacksRef.current;

          switch (data.event) {
            case 'agent_action':
              if (data.is_exploration) {
                cbs.onExplorationAction?.(data);
              } else {
                cbs.onAgentAction?.(data);
              }
              break;

            case 'agent_reasoning':
              const reasoningText = data.data?.reasoning || data.text;
              if (reasoningText) {
                cbs.onAgentReasoning?.(reasoningText);
              }
              break;

            case 'agent_thinking':
              cbs.onAgentThinking?.(data);
              break;

            case 'runner_status':
              cbs.onRunnerStatus?.(data.data);
              break;

            case 'clarification_needed':
              cbs.onClarificationNeeded?.(data);
              break;

            case 'error':
              cbs.onError?.(data.message || 'Unknown error');
              break;

            case 'complete':
              cbs.onComplete?.(data);
              break;

            case 'iteration_start':
              cbs.onIterationStart?.(data);
              break;

            case 'iteration_complete':
              cbs.onIterationComplete?.(data);
              break;
          }
        } catch (err) {
          console.error('Failed to parse WebSocket message:', err);
        }
      };

      ws.onerror = (error) => {
        console.error('Test gen WebSocket error:', error);
        isConnectingRef.current = false;
        callbacksRef.current.onError?.('WebSocket connection error');
      };

      ws.onclose = (event) => {
        setIsConnected(false);
        isConnectingRef.current = false;
        wsRef.current = null;

        // Clear heartbeat interval
        if (heartbeatIntervalRef.current) {
          clearInterval(heartbeatIntervalRef.current);
          heartbeatIntervalRef.current = null;
        }

        // Only attempt to reconnect if it was an abnormal closure
        // and we haven't already scheduled a reconnect
        if (jobId && event.code !== 1000 && !reconnectTimeoutRef.current) {
          reconnectTimeoutRef.current = setTimeout(() => {
            reconnectTimeoutRef.current = null;
            connectWebSocket();
          }, 3000);
        }
      };
    };

    // Small delay to ensure component is fully mounted
    const connectionTimer = setTimeout(connectWebSocket, 100);

    return () => {
      clearTimeout(connectionTimer);
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
        reconnectTimeoutRef.current = null;
      }
      if (heartbeatIntervalRef.current) {
        clearInterval(heartbeatIntervalRef.current);
        heartbeatIntervalRef.current = null;
      }
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      currentJobIdRef.current = null;
      isConnectingRef.current = false;
    };
  }, [jobId]); // REMOVED callbacks from dependencies!

  return {
    isConnected,
    sendMessage
  };
}
