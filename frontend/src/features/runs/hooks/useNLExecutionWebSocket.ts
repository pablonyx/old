import { useState, useEffect, useRef, useCallback } from 'react';
import { getRunWebSocketUrl } from '../api';
import { NLExecutionEvent, NLExecutionEventType } from '@/types/nl-execution';

export interface UseRunWebSocketOptions {
  enabled?: boolean;
  onMessage?: (event: NLExecutionEvent) => void;
  onConnect?: () => void;
  onDisconnect?: () => void;
  onError?: (error: Event) => void;
  reconnectAttempts?: number;
  reconnectDelay?: number;
}

export interface UseRunWebSocketReturn {
  events: NLExecutionEvent[];
  isConnected: boolean;
  lastEvent: NLExecutionEvent | null;
  clearEvents: () => void;
  reconnect: () => void;
}

const DEFAULT_RECONNECT_ATTEMPTS = 5;
const DEFAULT_RECONNECT_DELAY = 1000; // 1 second

/**
 * Hook for managing WebSocket connection to a test run
 * Handles real-time NL execution events with automatic reconnection
 */
export function useNLExecutionWebSocket(
  runId: string | null,
  options: UseRunWebSocketOptions = {}
): UseRunWebSocketReturn {
  const {
    enabled = true,
    onMessage,
    onConnect,
    onDisconnect,
    onError,
    reconnectAttempts = DEFAULT_RECONNECT_ATTEMPTS,
    reconnectDelay = DEFAULT_RECONNECT_DELAY,
  } = options;

  const [events, setEvents] = useState<NLExecutionEvent[]>([]);
  const [isConnected, setIsConnected] = useState(false);
  const [lastEvent, setLastEvent] = useState<NLExecutionEvent | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const reconnectCountRef = useRef(0);
  const mountedRef = useRef(true);

  const clearEvents = useCallback(() => {
    setEvents([]);
    setLastEvent(null);
  }, []);

  const connect = useCallback(() => {
    if (!runId || !enabled || wsRef.current?.readyState === WebSocket.OPEN) {
      return;
    }

    try {
      const wsUrl = getRunWebSocketUrl(runId);

      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        if (!mountedRef.current) return;

        setIsConnected(true);
        reconnectCountRef.current = 0;
        onConnect?.();
      };

      ws.onmessage = (event) => {
        if (!mountedRef.current) return;

        try {
          const data = JSON.parse(event.data) as NLExecutionEvent;

          setEvents((prev) => [...prev, data]);
          setLastEvent(data);
          onMessage?.(data);
        } catch (error) {
          console.error('[useRunWebSocket] Failed to parse message:', error);
        }
      };

      ws.onerror = (error) => {
        console.error('[useRunWebSocket] WebSocket error:', error);
        onError?.(error);
      };

      ws.onclose = () => {
        if (!mountedRef.current) return;

        setIsConnected(false);
        wsRef.current = null;
        onDisconnect?.();

        // Attempt reconnection if within retry limit
        if (
          reconnectCountRef.current < reconnectAttempts &&
          enabled &&
          mountedRef.current
        ) {
          reconnectCountRef.current++;

          reconnectTimeoutRef.current = setTimeout(() => {
            if (mountedRef.current) {
              connect();
            }
          }, reconnectDelay * Math.pow(2, reconnectCountRef.current - 1)); // Exponential backoff
        }
      };
    } catch (error) {
      console.error('[useRunWebSocket] Failed to create WebSocket:', error);
    }
  }, [runId, enabled, onConnect, onMessage, onError, onDisconnect, reconnectAttempts, reconnectDelay]);

  const disconnect = useCallback(() => {
    if (reconnectTimeoutRef.current) {
      clearTimeout(reconnectTimeoutRef.current);
      reconnectTimeoutRef.current = null;
    }

    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
  }, []);

  const reconnect = useCallback(() => {
    disconnect();
    reconnectCountRef.current = 0;
    connect();
  }, [connect, disconnect]);

  // Effect to manage connection lifecycle
  useEffect(() => {
    mountedRef.current = true;

    if (enabled && runId) {
      connect();
    }

    return () => {
      mountedRef.current = false;
      disconnect();
    };
  }, [runId, enabled, connect, disconnect]);

  return {
    events,
    isConnected,
    lastEvent,
    clearEvents,
    reconnect,
  };
}

/**
 * Helper hook to filter events by type
 */
export function useFilteredRunEvents(
  runId: string | null,
  eventTypes: NLExecutionEventType[],
  options?: UseRunWebSocketOptions
): UseRunWebSocketReturn {
  const [filteredEvents, setFilteredEvents] = useState<NLExecutionEvent[]>([]);

  const wsReturn = useNLExecutionWebSocket(runId, {
    ...options,
    onMessage: (event) => {
      if (eventTypes.includes(event.event)) {
        setFilteredEvents((prev) => [...prev, event]);
      }
      options?.onMessage?.(event);
    },
  });

  return {
    ...wsReturn,
    events: filteredEvents,
    clearEvents: () => {
      setFilteredEvents([]);
      wsReturn.clearEvents();
    },
  };
}
