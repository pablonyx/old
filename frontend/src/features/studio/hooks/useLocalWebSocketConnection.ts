'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { buildWsUrl } from '@/shared/utils/utils';

interface UseLocalWebSocketConnectionProps {
  sessionId: string;
  onMessage: (data: any) => void;
  onDebugMessage: (message: string) => void;
  onHealing?: (stepId: string, newSelector: string, confidence: number, reason: string) => void;
  enabled?: boolean;
}

// Global connection state to prevent multiple connections
const globalConnections = new Map<string, WebSocket>();
const globalConnectionStates = new Map<string, 'connecting' | 'connected' | 'disconnected'>();

export default function useLocalWebSocketConnection({
  sessionId,
  onMessage,
  onDebugMessage,
  onHealing,
  enabled = true
}: UseLocalWebSocketConnectionProps) {
  const [wsConnected, setWsConnected] = useState(false);
  const wsRef = useRef<WebSocket>(null as any);
  const reconnectTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const pendingRef = useRef<Map<string, (res: any) => void>>(new Map());
  const shouldReconnectRef = useRef(true);
  const cleanupRef = useRef<() => void>(() => {});
  const pingIntervalRef = useRef<NodeJS.Timeout | null>(null);

  // Store callbacks in refs to avoid recreating connect function
  const onMessageRef = useRef(onMessage);
  const onDebugMessageRef = useRef(onDebugMessage);
  const onHealingRef = useRef(onHealing);

  useEffect(() => {
    onMessageRef.current = onMessage;
  }, [onMessage]);

  useEffect(() => {
    onDebugMessageRef.current = onDebugMessage;
  }, [onDebugMessage]);

  useEffect(() => {
    onHealingRef.current = onHealing;
  }, [onHealing]);

  const connect = useCallback(async () => {
    if (!enabled || !sessionId) {
      return;
    }

    // Check global connection state
    const globalState = globalConnectionStates.get(sessionId);
    if (globalState === 'connecting' || globalState === 'connected') {
      // If connected, reuse existing connection
      if (globalState === 'connected') {
        const existingWs = globalConnections.get(sessionId);
        if (existingWs && existingWs.readyState === WebSocket.OPEN) {
          wsRef.current = existingWs;
          setWsConnected(true);

          // Add our message handler to the existing connection
          const ourMessageHandler = (event: MessageEvent) => {
            try {
              const data = JSON.parse(event.data);
              onMessageRef.current(data);

              // Handle healing events from reused connection
              if (data.event === 'command_status' && data.healed && onHealingRef.current) {
                // Use the stepId field that we now include in commands
                const stepId = data.stepId;
                if (stepId && data.new_selector) {
                  onHealingRef.current(
                    stepId,
                    data.new_selector,
                    data.healing_confidence || 0,
                    data.healing_reason || ''
                  );
                }
              }
            } catch (error) {
              console.error('[Local WS] Failed to parse message:', error);
            }
          };

          // Store the handler so we can remove it later
          existingWs.addEventListener('message', ourMessageHandler);
          cleanupRef.current = () => {
            existingWs.removeEventListener('message', ourMessageHandler);
          };

          return;
        }
      }
      return;
    }

    // Mark as connecting globally
    globalConnectionStates.set(sessionId, 'connecting');

    try {
      // Verify local runner is available
      const localRunnerCheck = await fetch(`http://localhost:9223/health`);
      if (!localRunnerCheck.ok) {
        onDebugMessageRef.current(`❌ Local runner not available`);
        globalConnectionStates.set(sessionId, 'disconnected');
        return;
      }

      onDebugMessageRef.current(`🔄 Checking agent connection for session ${sessionId}`);

      // Check if agent is connected before attempting WebSocket
      const statusCheck = await fetch(`http://localhost:8000/api/v1/connection-status/${sessionId}`);
      if (statusCheck.ok) {
        const status = await statusCheck.json();

        if (!status.has_agent && !status.has_heartbeat) {
          onDebugMessageRef.current(`⏳ Waiting for agent to connect... (no agent found)`);
          globalConnectionStates.set(sessionId, 'disconnected');

          // Retry in 2 seconds
          setTimeout(() => {
            if (shouldReconnectRef.current && enabled) {
              connect();
            }
          }, 2000);
          return;
        }
      }

      // Connect to backend's steps WebSocket endpoint (same as cloud mode)
      const wsUrl = buildWsUrl(`/api/v1/ws/steps/${sessionId}`);
      const ws = new WebSocket(wsUrl);

      ws.onopen = () => {
        onDebugMessageRef.current('✅ Connected to backend steps channel');
        setWsConnected(true);

        // Mark as connected globally and store the connection
        globalConnectionStates.set(sessionId, 'connected');
        globalConnections.set(sessionId, ws);

        shouldReconnectRef.current = true;

        // Send initial ping to establish connection
        ws.send(JSON.stringify({
          type: 'ping',
          id: `ping-${Date.now()}`
        }));

        // Set up periodic ping to keep connection alive
        if (pingIntervalRef.current) {
          clearInterval(pingIntervalRef.current);
        }
        pingIntervalRef.current = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({
              type: 'ping',
              id: `ping-${Date.now()}`
            }));
          }
        }, 30000); // Ping every 30 seconds
      };

      // Store message handler reference
      const messageHandler = (event: MessageEvent) => {
        try {
          const data = JSON.parse(event.data);
          onMessageRef.current(data);

          // Handle command_status responses for awaitResult
          if (data.event === 'command_status') {
            const lookupId = data.actionId || data.id;
            const resolver = pendingRef.current.get(lookupId);

            if (resolver) {
              onDebugMessageRef.current(`✅ Resolving promise for ${lookupId} with status: ${data.status}`);
              resolver(data);
              pendingRef.current.delete(lookupId);
            }

            // Handle healing events
            if (data.healed && onHealingRef.current) {
              // Use the stepId field that we now include in commands
              const stepId = data.stepId;
              if (stepId && data.new_selector) {
                onHealingRef.current(
                  stepId,
                  data.new_selector,
                  data.healing_confidence || 0,
                  data.healing_reason || ''
                );
              }
            }
          }
        } catch (error) {
          console.error('[Local WS] Failed to parse message:', error);
        }
      };

      ws.onmessage = messageHandler;

      ws.onerror = (error) => {
        console.error('[Local WS] WebSocket error:', error);
        onDebugMessageRef.current(`❌ WebSocket error occurred`);
        globalConnectionStates.set(sessionId, 'disconnected');
        globalConnections.delete(sessionId);
      };

      ws.onclose = (event) => {
        setWsConnected(false);
        wsRef.current = null as any;

        // Clean up ping interval
        if (pingIntervalRef.current) {
          clearInterval(pingIntervalRef.current);
          pingIntervalRef.current = null;
        }

        // Clean up global state
        globalConnectionStates.set(sessionId, 'disconnected');
        globalConnections.delete(sessionId);

        // Clear any pending promises
        if (pendingRef.current.size > 0) {
          pendingRef.current.forEach((resolver, actionId) => {
            resolver({
              actionId,
              status: 'failed',
              error: 'WebSocket connection closed'
            });
          });
          pendingRef.current.clear();
        }

        // Only reconnect if enabled, should reconnect, and wasn't a normal closure
        if (enabled && shouldReconnectRef.current && event.code !== 1000 && event.code !== 1001) {
          // For 1006 errors, use shorter retry interval as it's likely waiting for agent
          const retryDelay = event.code === 1006 ? 2000 : 5000;
          onDebugMessageRef.current(`❌ Connection lost (${event.code}), reconnecting in ${retryDelay/1000} seconds...`);
          reconnectTimeoutRef.current = setTimeout(() => {
            if (shouldReconnectRef.current) {
              connect();
            }
          }, retryDelay);
        } else {
          onDebugMessageRef.current(`❌ Connection closed (${event.code})`);
        }
      };

      wsRef.current = ws;
    } catch (error) {
      console.error('[Local WS] Failed to connect:', error);
      onDebugMessageRef.current(`❌ Failed to connect: ${error}`);
      globalConnectionStates.set(sessionId, 'disconnected');
      globalConnections.delete(sessionId);
    }
  }, [sessionId, enabled]); // Remove onMessage and onDebugMessage from dependencies

  useEffect(() => {
    if (enabled && sessionId) {
      connect();
    }

    return () => {
      shouldReconnectRef.current = false;
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
        reconnectTimeoutRef.current = null;
      }

      // Clean up ping interval
      if (pingIntervalRef.current) {
        clearInterval(pingIntervalRef.current);
        pingIntervalRef.current = null;
      }

      // Only close if this instance owns the connection
      const globalWs = globalConnections.get(sessionId);
      if (wsRef.current && wsRef.current === globalWs) {
        if (wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.close(1000, 'Component unmounting');
        }
        globalConnectionStates.delete(sessionId);
        globalConnections.delete(sessionId);
      }
    };
  }, [connect, enabled, sessionId]);

  // Implement awaitResult for compatibility with cloud mode
  const awaitResult = useCallback(async (id: string): Promise<any> => {
    onDebugMessageRef.current(`⏳ Waiting for result with id=${id}`);

    return new Promise(res => {
      pendingRef.current.set(id, res);
      onDebugMessageRef.current(`  Added to pending map (size: ${pendingRef.current.size})`);
    });
  }, []);

  return {
    wsConnected,
    wsRef,
    awaitResult
  };
}
