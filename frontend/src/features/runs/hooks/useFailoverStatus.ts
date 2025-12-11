import { useState, useEffect } from 'react';
import { createWebSocket } from '@/shared/api/websocket';

export interface FailoverStatus {
  stage: 'analyzing' | 'generating' | 'running' | 'complete' | 'failed';
  message: string;
  attemptNumber?: number;
  error?: string;
  newRunId?: string;
}

interface FailoverStartedEvent {
  type: 'failover_started';
  failed_run_id: string;
  test_id: string;
  attempt_number: number;
}

interface FailoverProgressEvent {
  type: 'failover_progress';
  failed_run_id: string;
  stage: 'analyzing' | 'generating' | 'running' | 'complete';
  message: string;
}

interface FailoverCompleteEvent {
  type: 'failover_complete';
  failed_run_id: string;
  new_run_id: string;
  success: boolean;
  error?: string;
}

type FailoverEvent = FailoverStartedEvent | FailoverProgressEvent | FailoverCompleteEvent;

export function useFailoverStatus(runId: string) {
  const [failoverStatus, setFailoverStatus] = useState<FailoverStatus | null>(null);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      try {
        const data = JSON.parse(event.data) as FailoverEvent;

        if (data.type === 'failover_started' && data.failed_run_id === runId) {
          setFailoverStatus({
            stage: 'analyzing',
            message: 'AI failover initiated...',
            attemptNumber: data.attempt_number,
          });
        } else if (data.type === 'failover_progress' && data.failed_run_id === runId) {
          setFailoverStatus(prev => ({
            ...prev,
            stage: data.stage,
            message: data.message,
            attemptNumber: prev?.attemptNumber,
          }));
        } else if (data.type === 'failover_complete' && data.failed_run_id === runId) {
          if (data.success) {
            setFailoverStatus(prev => ({
              ...prev,
              stage: 'complete',
              message: 'Test successfully regenerated!',
              newRunId: data.new_run_id,
              attemptNumber: prev?.attemptNumber,
            }));
          } else {
            setFailoverStatus(prev => ({
              ...prev,
              stage: 'failed',
              message: 'Failover unsuccessful',
              error: data.error,
              attemptNumber: prev?.attemptNumber,
            }));
          }
        }
      } catch (error) {
        console.error('Error parsing failover event:', error);
      }
    };

    // Create WebSocket connection for failover events
    const { disconnect } = createWebSocket('/api/v1/ws/events', {
      onMessage: handleMessage,
    });

    return () => {
      disconnect();
    };
  }, [runId]);

  return failoverStatus;
}
