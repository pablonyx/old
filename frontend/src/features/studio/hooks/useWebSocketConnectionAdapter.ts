'use client';

import { useMemo, MutableRefObject } from 'react';
import { useWebSocketConnection } from '.';
import { useSetCurrentUrl, useUpdateVariable, Variable } from '../context/RunSession';


interface UseWebSocketConnectionAdapterProps {
  sessionId: string | undefined;
  onMessage?: (data: any) => void;
  onDebugMessage?: (message: string) => void;
  onHealing?: (stepId: string, newSelector: string, confidence: number, reason: string) => void;
}

/**
 * This adapter converts the output of useWebSocketConnection to be compatible
 * with components that expect a strict WebSocket reference
 */
export function useWebSocketConnectionAdapter({
  sessionId,
  onMessage,
  onDebugMessage,
  onHealing
}: UseWebSocketConnectionAdapterProps) {

  const setCurrentUrl = useSetCurrentUrl();
  const updateVariable = useUpdateVariable();

  // Use the original hook
  const { wsConnected, wsRef: originalWsRef, reconnect, addWsDebug, awaitResult } = useWebSocketConnection({
    sessionId,
    onMessage: (data) => {
      if (data?.event === 'url' && data?.href) {
        setCurrentUrl(data.href);
      }

      // Handle variable updates from the runner
      if (data?.event === 'variable_update' && data?.data) {
        const variableData = data.data;
        const variable: Variable = {
          name: variableData.name,
          value: variableData.value,
          type: variableData.type || typeof variableData.value,
          source: variableData.source || 'user',
          timestamp: variableData.timestamp || Date.now(),
          reserved: variableData.reserved || false,
        };
        updateVariable(variable);
      }

      // Handle variables_changed notification - re-fetch all variables
      if (data?.event === 'variables_changed') {
        // Request fresh variables from runner
        if (originalWsRef.current && originalWsRef.current.readyState === WebSocket.OPEN) {
          const getVariablesCmd = {
            type: 'getVariables',
            id: `get-vars-${Date.now()}`,
            timestamp: new Date().toISOString()
          };
          originalWsRef.current.send(JSON.stringify(getVariablesCmd));
        }
      }

      // Handle healing events from command_status
      if (data?.event === 'command_status' && data?.healed) {
        // Use the stepId field that we now include in commands
        const stepId = data.stepId;
        if (stepId && data.new_selector && onHealing) {
          onHealing(
            stepId,
            data.new_selector,
            data.healing_confidence || 0,
            data.healing_reason || ''
          );
        }
      }

      if (onMessage) onMessage(data);
    },
    onDebugMessage
  });

  // Create a proxy that forwards to the real WebSocket when available
  const proxyWebSocket = useMemo(() => {
    const eventListeners = new Map<string, Set<EventListener>>();

    const proxy = {
      send: (data: string | ArrayBufferLike | Blob | ArrayBufferView) => {
        if (originalWsRef.current) {
          originalWsRef.current.send(data);
        }
      },
      addEventListener: (type: string, listener: EventListener, options?: boolean | AddEventListenerOptions) => {
        // Store listener for when WebSocket connects
        if (!eventListeners.has(type)) {
          eventListeners.set(type, new Set());
        }
        eventListeners.get(type)!.add(listener);

        // Add to real WebSocket if available
        if (originalWsRef.current) {
          originalWsRef.current.addEventListener(type, listener, options);
        }
      },
      removeEventListener: (type: string, listener: EventListener, options?: boolean | EventListenerOptions) => {
        // Remove from stored listeners
        eventListeners.get(type)?.delete(listener);

        // Remove from real WebSocket if available
        if (originalWsRef.current) {
          originalWsRef.current.removeEventListener(type, listener, options);
        }
      },
      close: (code?: number, reason?: string) => {
        if (originalWsRef.current) {
          originalWsRef.current.close(code, reason);
        }
      },
      get readyState() {
        return originalWsRef.current?.readyState || WebSocket.CLOSED;
      }
    };

    // Re-attach listeners when WebSocket changes
    const attachListeners = () => {
      if (originalWsRef.current) {
        eventListeners.forEach((listeners, type) => {
          listeners.forEach(listener => {
            originalWsRef.current!.addEventListener(type, listener);
          });
        });
      }
    };

    // Watch for WebSocket changes
    let lastWs = originalWsRef.current;
    const checkInterval = setInterval(() => {
      if (originalWsRef.current !== lastWs) {
        lastWs = originalWsRef.current;
        attachListeners();
      }
    }, 100);

    // Cleanup on unmount
    if (typeof window !== 'undefined') {
      window.addEventListener('beforeunload', () => clearInterval(checkInterval));
    }

    return proxy as unknown as WebSocket;
  }, [originalWsRef]);

  // Build a "ref-like" object whose `current` getter always reflects the latest value
  const safeWsRef = useMemo(() => {
    const refObj = {} as MutableRefObject<WebSocket>;
    Object.defineProperty(refObj, 'current', {
      get() {
        return proxyWebSocket;
      }
    });
    return refObj;
  }, [proxyWebSocket]);

  return {
    wsConnected,
    wsRef: safeWsRef,
    reconnect,
    addWsDebug,
    awaitResult
  };
}
