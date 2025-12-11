import { useState, useEffect, useRef } from 'react';
import { createWebSocket } from '@/shared/api/websocket';
import type { FailoverStatus } from './useFailoverStatus';

/**
 * Hook to track failover status for multiple runs on the results page
 */
export function useFailoverStatuses() {
  const [failoverStatuses, setFailoverStatuses] = useState<Map<string, FailoverStatus>>(new Map());
  const wsRef = useRef<{ disconnect: () => void } | null>(null);

  useEffect(() => {
    const { disconnect } = createWebSocket('/api/v1/ws/run-events', {
      onOpen: (ws) => {
        // Subscribe to all run events to catch failover notifications
        ws.send(JSON.stringify({
          type: 'subscribe',
          channels: ['run_events']
        }));
      },
      onMessage: (event) => {
        try {
          const data = JSON.parse(event.data);

          if (data.event === 'failover_started') {
            setFailoverStatuses(prev => {
              const newMap = new Map(prev);
              newMap.set(data.data.failed_run_id, {
                stage: 'analyzing',
                message: 'AI Failover started',
                attemptNumber: data.data.attempt_number
              });
              return newMap;
            });
          }

          if (data.event === 'failover_progress') {
            setFailoverStatuses(prev => {
              const newMap = new Map(prev);
              const existing = newMap.get(data.data.failed_run_id);
              if (existing) {
                newMap.set(data.data.failed_run_id, {
                  ...existing,
                  stage: data.data.stage,
                  message: data.data.message
                });
              }
              return newMap;
            });
          }

          if (data.event === 'failover_complete') {
            setFailoverStatuses(prev => {
              const newMap = new Map(prev);
              const existing = newMap.get(data.data.failed_run_id);
              if (existing) {
                newMap.set(data.data.failed_run_id, {
                  ...existing,
                  stage: data.data.success ? 'complete' : 'failed',
                  newRunId: data.data.new_run_id,
                  error: data.data.error
                });
              }
              return newMap;
            });

            // Remove completed status after 10 seconds
            setTimeout(() => {
              setFailoverStatuses(prev => {
                const newMap = new Map(prev);
                newMap.delete(data.data.failed_run_id);
                return newMap;
              });
            }, 10000);
          }
        } catch (error) {
          console.error('Failed to parse WebSocket message:', error);
        }
      }
    });

    wsRef.current = { disconnect };

    return () => {
      disconnect();
    };
  }, []);

  return failoverStatuses;
}
