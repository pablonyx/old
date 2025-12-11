/**
 * Hook for managing recording WebSocket connection
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { ProcessRecordingEventMessage, RecordingEvent, RecordingStepEvent } from '../types';

interface UseRecordingWebSocketProps {
  sessionId: string;
  enabled?: boolean;
  onStepEvent?: (event: RecordingStepEvent) => void;
  onDebugMessage?: (message: string) => void;
}

interface UseRecordingWebSocketReturn {
  isConnected: boolean;
  processEvent: (event: RecordingEvent) => void;
  startRecording: () => void;
  stopRecording: () => void;
}

export function useRecordingWebSocket({
  sessionId,
  enabled = true,
  onStepEvent,
  onDebugMessage
}: UseRecordingWebSocketProps): UseRecordingWebSocketReturn {
  const [isConnected, setIsConnected] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimeoutRef = useRef<NodeJS.Timeout>(null);
  const reconnectAttemptsRef = useRef(0);

  // WebSocket URL - adjust based on your environment
  const getWebSocketUrl = useCallback(() => {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const host = process.env.NEXT_PUBLIC_API_URL || window.location.host;
    return `${protocol}//${host}/api/v1/recording/ws/${sessionId}`;
  }, [sessionId]);

  // Process recording event
  const processEvent = useCallback((event: RecordingEvent) => {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      console.warn('[Recording WS] Not connected, cannot process event');
      return;
    }

    const message: ProcessRecordingEventMessage = {
      type: 'process_recording_event',
      event
    };

    wsRef.current.send(JSON.stringify(message));
    onDebugMessage?.(`[Recording WS] Sent event: ${event.type}`);
  }, [onDebugMessage]);

  // Start recording
  const startRecording = useCallback(() => {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      console.warn('[Recording WS] Not connected, cannot start recording');
      return;
    }

    wsRef.current.send(JSON.stringify({
      type: 'start_recording',
      session_id: sessionId
    }));
    onDebugMessage?.('[Recording WS] Started recording');
  }, [sessionId, onDebugMessage]);

  // Stop recording
  const stopRecording = useCallback(() => {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      console.warn('[Recording WS] Not connected, cannot stop recording');
      return;
    }

    wsRef.current.send(JSON.stringify({
      type: 'stop_recording',
      session_id: sessionId
    }));
    onDebugMessage?.('[Recording WS] Stopped recording');
  }, [sessionId, onDebugMessage]);

  // Connect to WebSocket
  const connect = useCallback(() => {
    if (!enabled || !sessionId) return;

    try {
      const url = getWebSocketUrl();
      onDebugMessage?.(`[Recording WS] Connecting to ${url}`);

      const ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => {
        setIsConnected(true);
        reconnectAttemptsRef.current = 0;
        onDebugMessage?.('[Recording WS] Connected successfully');
      };

      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);

          // Handle step events
          if (data.type?.startsWith('recording.')) {
            onStepEvent?.(data as RecordingStepEvent);
          }

          // Handle other message types
          switch (data.type) {
            case 'recording.started':
              onDebugMessage?.('[Recording WS] Recording started confirmation');
              break;
            case 'recording.stopped':
              onDebugMessage?.(`[Recording WS] Recording stopped - ${data.data.step_count} steps created`);
              break;
            case 'pong':
              // Keep-alive response
              break;
            default:
              onDebugMessage?.(`[Recording WS] Unknown message type: ${data.type}`);
          }
        } catch (error) {
          console.error('[Recording WS] Error parsing message:', error);
        }
      };

      ws.onerror = (error) => {
        console.error('[Recording WS] Error:', error);
        onDebugMessage?.('[Recording WS] Connection error');
      };

      ws.onclose = () => {
        setIsConnected(false);
        wsRef.current = null;

        // Attempt reconnection if enabled
        if (enabled && reconnectAttemptsRef.current < 5) {
          reconnectAttemptsRef.current++;
          const delay = Math.min(1000 * Math.pow(2, reconnectAttemptsRef.current), 10000);
          onDebugMessage?.(`[Recording WS] Reconnecting in ${delay}ms (attempt ${reconnectAttemptsRef.current})`);

          reconnectTimeoutRef.current = setTimeout(() => {
            connect();
          }, delay);
        }
      };

    } catch (error) {
      console.error('[Recording WS] Failed to connect:', error);
      onDebugMessage?.(`[Recording WS] Failed to connect: ${error}`);
    }
  }, [enabled, sessionId, getWebSocketUrl, onStepEvent, onDebugMessage]);

  // Disconnect from WebSocket
  const disconnect = useCallback(() => {
    if (reconnectTimeoutRef.current) {
      clearTimeout(reconnectTimeoutRef.current);
    }

    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }

    setIsConnected(false);
  }, []);

  // Keep-alive ping
  useEffect(() => {
    if (!isConnected) return;

    const interval = setInterval(() => {
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'ping' }));
      }
    }, 30000); // Every 30 seconds

    return () => clearInterval(interval);
  }, [isConnected]);

  // Connect/disconnect based on enabled state
  useEffect(() => {
    if (enabled) {
      connect();
    } else {
      disconnect();
    }

    return () => {
      disconnect();
    };
  }, [enabled, connect, disconnect]);

  return {
    isConnected,
    processEvent,
    startRecording,
    stopRecording
  };
}
