import { useEffect, useState, useRef } from 'react';

interface DraftEvent {
  event: string;
  data?: any;
  message?: string;
  timestamp: string;
}

export function useDraftWebSocket(jobId: string) {
  const [events, setEvents] = useState<DraftEvent[]>([]);
  const [isConnected, setIsConnected] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    if (!jobId) return;

    const connect = () => {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const host = window.location.host;
      const wsUrl = `${protocol}//${host}/api/v1/ws/ai/draft/${jobId}`;

      try {
        wsRef.current = new WebSocket(wsUrl);

        wsRef.current.onopen = () => {
          setIsConnected(true);
        };

        wsRef.current.onmessage = (event) => {
          try {
            const data = JSON.parse(event.data);

            // Create a human-readable message
            let message = '';
            if (data.event === 'agent_action') {
              message = `Agent: ${data.data?.action || 'Working...'}`;
            } else if (data.event === 'agent_reasoning') {
              // For reasoning, we want to accumulate the text, not replace it
              const reasoning = data.data?.reasoning || '';
              message = reasoning; // Store full reasoning text
            } else if (data.event === 'runner_status') {
              const status = data.data?.status;
              const cmd = data.data?.data?.command || 'Command';
              message = `Runner: ${cmd} - ${status}`;
            } else if (data.event === 'clarification_needed') {
              message = `Clarification: ${data.data?.question}`;
            } else if (data.event === 'test_completed') {
              message = 'Test generation completed!';
            } else if (data.event === 'error') {
              message = `Error: ${data.data?.error || 'Unknown error'}`;
            } else if (data.event === 'auth_module_starting') {
              message = `Running authentication module...`;
            } else if (data.event === 'auth_module_completed') {
              message = `Authentication completed successfully`;
            } else if (data.event === 'auth_module_failed') {
              message = `Authentication failed: ${data.data?.error || 'Unknown error'}`;
            } else {
              message = data.event.replace(/_/g, ' ');
            }

            const draftEvent: DraftEvent = {
              event: data.event,
              data: data.data,
              message,
              timestamp: new Date().toLocaleTimeString(),
            };

            // Special handling for agent_reasoning to accumulate text
            if (data.event === 'agent_reasoning') {
              setEvents(prev => {
                // Find if there's already a reasoning event
                const existingReasoningIndex = prev.findIndex(e => e.event === 'agent_reasoning');
                if (existingReasoningIndex >= 0) {
                  // Update the existing reasoning event by appending text
                  const updated = [...prev];
                  const existingReasoning = updated[existingReasoningIndex].message || '';
                  updated[existingReasoningIndex] = {
                    ...updated[existingReasoningIndex],
                    message: existingReasoning + message,
                    timestamp: draftEvent.timestamp,
                  };
                  return updated;
                } else {
                  // Add new reasoning event
                  return [...prev, draftEvent];
                }
              });
            } else {
              // For other events, just append
              setEvents(prev => [...prev, draftEvent]);
            }
          } catch (err) {
            console.error('Error parsing draft WebSocket message:', err);
          }
        };

        wsRef.current.onerror = (error) => {
          console.error('Draft WebSocket error:', error);
          setIsConnected(false);
        };

        wsRef.current.onclose = () => {
          setIsConnected(false);

          // Reconnect after 3 seconds if component is still mounted
          reconnectTimeoutRef.current = setTimeout(() => {
            connect();
          }, 3000);
        };
      } catch (err) {
        console.error('Error creating draft WebSocket:', err);
      }
    };

    connect();

    // Cleanup
    return () => {
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
      }
      if (wsRef.current) {
        wsRef.current.close();
      }
    };
  }, [jobId]);

  return {
    events,
    isConnected,
  };
}
