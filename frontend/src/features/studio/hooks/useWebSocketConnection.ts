'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { buildWsUrl } from '@/shared/utils/utils';
import { useRunSession } from '../context/RunSession';
import { isAIReasoningEvent, aiEventToLogEntry } from '../types/aiEvents';

interface UseWebSocketConnectionProps {
  sessionId: string | undefined;
  onMessage?: (data: any) => void;
  onDebugMessage?: (message: string) => void;
}

// Define the command status response type
interface CommandStatusResponse {
  actionId: string;
  status: 'passed' | 'failed';
  error?: string;
  stored_vars?: Record<string, any>;
}

export default function useWebSocketConnection({
  sessionId,
  onMessage,
  onDebugMessage
}: UseWebSocketConnectionProps) {
  const [wsConnected, setWsConnected] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const [_, dispatch] = useRunSession();
  const retryCountRef = useRef(0);
  const maxRetries = 5;

  /* keep latest callbacks so stale state is never used */
  const onMessageRef = useRef<((d: any) => void) | null>(null);
  const onDebugMessageRef = useRef<((m: string) => void) | null>(null);

  useEffect(() => { onMessageRef.current = onMessage || null; }, [onMessage]);
  useEffect(() => { onDebugMessageRef.current = onDebugMessage || null; }, [onDebugMessage]);

  // key = actionId  →  resolver(result)
  // Use a ref to prevent the map from being recreated on reconnects
  const pendingRef = useRef<Map<string, (res: CommandStatusResponse) => void>>(
    new Map<string, (res: CommandStatusResponse) => void>()
  );
  // Track all received actionIds for debugging
  const receivedIds = useRef<Set<string>>(new Set());

  // Track execution attempts to prevent duplicate runs
  const executionTracker = useRef<Map<string, number>>(new Map());

  const addWsDebug = useCallback(
    (message: string) => {
      onDebugMessageRef.current?.(message);
    },
    []
  );

  const reconnectEnabledRef = useRef(true);

  const reconnect = useCallback(() => {
    if (!sessionId || !reconnectEnabledRef.current) {
      return;
    }
    if (wsRef.current && wsRef.current.readyState <= 1) {

      return; // already connecting/open
    }

    // Clear any pending promises from previous connection
    if (pendingRef.current.size > 0) {
      addWsDebug(`⚠️ Clearing ${pendingRef.current.size} orphaned promises due to reconnection`);
      pendingRef.current.forEach((resolver, actionId) => {
        addWsDebug(`  - Rejecting orphaned promise for actionId: ${actionId}`);
        resolver({
          actionId,
          status: 'failed',
          error: 'WebSocket connection lost'
        } as CommandStatusResponse);
      });
      pendingRef.current.clear();
    }

    const wsUrl = buildWsUrl(`/api/v1/ws/steps/${sessionId}`);
    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    ws.onopen = () => {
      // Store session ID globally for StudioCanvas timing logs
      (window as any).currentSessionId = sessionId;
      setWsConnected(true);
      dispatch({ t: 'CONNECT' });
      addWsDebug(`✅ WebSocket connected to session ${sessionId}`);

      // Reset retry count on successful connection
      retryCountRef.current = 0;

      // Request variables from the runner after connection is established
      const getVariablesCmd = {
        type: 'getVariables',
        id: `get-vars-${Date.now()}`,
        timestamp: new Date().toISOString()
      };
      ws.send(JSON.stringify(getVariablesCmd));
      addWsDebug('📋 Requested variables from runner');
    };

    ws.onmessage = evt => {
      let data;
      try {
        data = JSON.parse(evt.data);
      } catch (e) {
        console.error('[WebSocket] Failed to parse message:', e, 'Raw data:', evt.data);
        return;
      }

      // Handle messages wrapped in {"raw": "..."} from backend
      if (data.raw && typeof data.raw === 'string') {
        try {
          const unwrapped = JSON.parse(data.raw);
          data = unwrapped;
        } catch (e) {
          // If parsing fails, use the raw string as-is
          console.warn('[WebSocket] Failed to parse raw field:', e);
        }
      }

      // Log AI substep messages specifically
      if (data.type === 'ai_substep') {

        // Handle AI_NL messages that use type instead of event
        // Convert to log entry and dispatch
        if (isAIReasoningEvent(data)) {
          const logEntry = aiEventToLogEntry(data);
          dispatch({ t: 'LOG', payload: logEntry });
          addWsDebug(`🤖 AI reasoning event (type format): ai_substep for step ${data.stepId}`);
        }
      }

      /* ①  fan-out to Studio if it passed a handler */
      if (onMessageRef.current) onMessageRef.current(data);

      // Add detailed debug logging for all command_status messages
      if (data.event === 'command_status') {
        addWsDebug(`📥 command_status received: actionId=${data.actionId || data.id}, status=${data.status}, pending count=${pendingRef.current.size}`);

        // Log all pending promises for debugging
        if (pendingRef.current.size > 0) {
          addWsDebug(`  Pending promises: ${Array.from(pendingRef.current.keys()).join(', ')}`);
        }
      }

      /* ②  ALSO push into RunSession */
      switch (data.event) {
        case 'log':
          dispatch({ t: 'LOG', payload: data });
          break;
        case 'network':
          dispatch({ t: 'NET', payload: data });
          break;
        case 'ai_substep':
        case 'ai_nl_substep':  // Handle both ai_substep and ai_nl_substep
        case 'ai_wait_status':
          // Convert AI reasoning events to log entries
          // Handle the nested structure where substep is in data.data.substep
          const aiEvent = data.event === 'ai_nl_substep' && data.data?.substep
            ? { event: 'ai_substep', stepId: data.stepId, substep: data.data.substep }
            : data;

          if (isAIReasoningEvent(aiEvent)) {
            const logEntry = aiEventToLogEntry(aiEvent);
            dispatch({ t: 'LOG', payload: logEntry });
            addWsDebug(`🤖 AI reasoning event: ${data.event} for step ${data.stepId}`);
          }
          break;
        case 'variable_update':
          // Handle individual variable updates from the runner
          if (data.data && data.data.name) {
            dispatch({
              t: 'VARIABLE_UPDATE',
              payload: {
                name: data.data.name,
                value: data.data.value,
                type: data.data.type || typeof data.data.value,
                source: data.data.source || 'user',
                timestamp: data.data.timestamp || Date.now(),
                reserved: data.data.reserved || false
              }
            });
          }
          break;
        case 'variables_changed':
          // Generic notification that variables have changed
          // Could trigger a full refresh here if needed
          break;
        case 'auth_validation_status':
          // Handle auth validation status from runner
          addWsDebug(`🔐 Auth validation status: ${data.authValid ? 'VALID' : 'INVALID'}`);
          // Pass this through to Studio via onMessage so it can update AuthDependencyPanel
          break;
        case 'command_status':
          if (data.actionId) receivedIds.current.add(data.actionId);
          if (data.id) receivedIds.current.add(data.id);

          dispatch({
            t: 'RES', payload: {
              actionId: data.actionId || data.id,
              status: data.status,
              error: data.error,
              stored_vars: data.stored_vars,
              original_selector: data.original_selector,
              new_selector: data.new_selector,
              healing_confidence: data.healing_confidence,
              healing_reason: data.healing_reason
            }
          });

          // ⚡️ unblock whoever is awaiting this id
          const lookupId = data.actionId || data.id;
          const resolver = pendingRef.current.get(lookupId);

          if (resolver) {
            addWsDebug(`✅ Resolving promise for ${lookupId} with status: ${data.status}`);
            resolver(data as CommandStatusResponse);
            pendingRef.current.delete(lookupId);
          } else {
            // Log mismatched responses for debugging
            addWsDebug(`⚠️ No pending promise found for ${lookupId}`);

            // If we have pending promises but can't match, there might be an ID mismatch
            if (pendingRef.current.size > 0) {
              addWsDebug(`  🔍 Attempting fuzzy match...`);
              const pendingKeys = Array.from(pendingRef.current.keys());

              // Only use emergency fallback if we have exactly one pending promise
              // to avoid resolving the wrong promise
              if (pendingKeys.length === 1) {
                const firstKey = pendingKeys[0];
                addWsDebug(`  ⚠️ EMERGENCY: Using single pending promise ${firstKey}`);
                const emergencyResolver = pendingRef.current.get(firstKey);
                if (emergencyResolver) {
                  emergencyResolver(data as CommandStatusResponse);
                  pendingRef.current.delete(firstKey);
                }
              } else {
                addWsDebug(`  ❌ Multiple pending promises (${pendingKeys.length}), cannot auto-resolve`);
              }
            }
          }
          break;
        default:
        /* ignore frame / domSnapshot etc here */
      }
    };

    ws.onclose = (event) => {
      addWsDebug(`🔌 WebSocket disconnected: code=${event.code}, reason=${event.reason}`);

      // Clear any pending promises
      if (pendingRef.current.size > 0) {
        addWsDebug(`  Clearing ${pendingRef.current.size} pending promises`);
        pendingRef.current.forEach((resolver, actionId) => {
          resolver({
            actionId,
            status: 'failed',
            error: 'WebSocket connection closed'
          } as CommandStatusResponse);
        });
        pendingRef.current.clear();
      }

      setWsConnected(false);
      dispatch({ t: 'DISCONNECT' });

      // Don't retry if it's a 4401 error (no control connection)
      if (event.code === 4401) {
        addWsDebug(`❌ Not retrying - code 4401 means no control connection exists for this session`);
        reconnectEnabledRef.current = false; // Permanently disable reconnection for this session
        retryCountRef.current = 0;
        return;
      }

      // Only retry for certain error codes, not for intentional disconnects
      const shouldRetry = (
        event.code === 1006 || // Abnormal closure
        event.code === 1012 || // Service restart
        event.code === 1013    // Try again later
      ) && sessionId !== undefined &&
        sessionId !== null &&
        retryCountRef.current < maxRetries; // Only retry if we still have a valid sessionId and haven't exceeded max retries

      if (shouldRetry) {
        retryCountRef.current += 1;
        const retryDelay = Math.min(1000 * Math.pow(2, retryCountRef.current - 1), 30000); // Exponential backoff, max 30s
        addWsDebug(`⏳ Will retry connection in ${retryDelay / 1000}s (attempt ${retryCountRef.current}/${maxRetries})...`);
        setTimeout(() => reconnect(), retryDelay);
      } else {
        if (retryCountRef.current >= maxRetries) {
          addWsDebug(`❌ Max retries (${maxRetries}) exceeded - stopping reconnection attempts`);
        } else {
          addWsDebug(`❌ Not retrying - code ${event.code} indicates intentional disconnect`);
        }
        retryCountRef.current = 0; // Reset retry count
      }
    };

    ws.onerror = (error) => {
      addWsDebug(`❌ WebSocket error: ${error}`);
    };
  }, [sessionId, dispatch, addWsDebug]);

  useEffect(() => {
    if (!sessionId) {
      // When sessionId is undefined, just disconnect without resetting state
      // This prevents clearing scenario variables during initial load
      if (wsRef.current) {
        wsRef.current.close(1000, 'no session');
        wsRef.current = null;
      }
      setWsConnected(false);
      dispatch({ t: 'DISCONNECT' });
      return;
    }
    // Enable reconnection for new sessions
    reconnectEnabledRef.current = true;
    retryCountRef.current = 0;
    reconnect();
    const currentPending = pendingRef.current;
    const currentWs = wsRef.current;
    return () => {
      // Clean up pending promises on unmount
      if (currentPending.size > 0) {
        addWsDebug(`🧹 Cleaning up ${currentPending.size} pending promises on unmount`);
        currentPending.clear();
      }
      if (currentWs) {
        currentWs.close(1000, 'cleanup');
        wsRef.current = null;
      }
    };
  }, [sessionId, dispatch, reconnect, addWsDebug]);

  const awaitResult = (id: string): Promise<CommandStatusResponse> => {
    addWsDebug(`⏳ Waiting for result with id=${id}`);

    // Track execution attempts
    const attempts = executionTracker.current.get(id) || 0;
    executionTracker.current.set(id, attempts + 1);

    if (attempts > 0) {
      addWsDebug(`⚠️ WARNING: Multiple execution attempts (${attempts + 1}) for id=${id}`);
    }

    // Check if we're already waiting for this ID
    if (pendingRef.current.has(id)) {
      addWsDebug(`⚠️ ERROR: Duplicate awaitResult for ${id} - rejecting to prevent duplicate execution`);

      // Reject immediately to prevent duplicate execution
      return Promise.reject(new Error(`Duplicate execution attempted for command ${id}`));
    }

    return new Promise(res => {
      pendingRef.current.set(id, res);
      addWsDebug(`  Added to pending map (size: ${pendingRef.current.size})`);
    });
  };

  return {
    wsConnected,
    wsRef,
    reconnect,
    addWsDebug,
    awaitResult
  };
}
