import { useCallback, useEffect, useRef, useState } from 'react';
import { buildWsUrl } from '@/shared/utils/utils';

interface UseUnifiedRunnerConnectionOptions {
  sessionId: string;
  onMessage?: (message: any) => void;
  onConnect?: () => void;
  onDisconnect?: () => void;
}

// Protocol message types (inline since we can't import from runner-protocol in browser)
interface RunnerMessage {
  id: string;
  type: string;
  timestamp: number;
  sessionId?: string;
  [key: string]: any;
}

interface RunnerResponse {
  id: string;
  type: string;
  timestamp: number;
  success: boolean;
  error?: string;
  data?: any;
}

export function useUnifiedRunnerConnection({
  sessionId,
  onMessage,
  onConnect,
  onDisconnect,
}: UseUnifiedRunnerConnectionOptions) {
  const [isConnected, setIsConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const pendingRequests = useRef<Map<string, (response: RunnerResponse) => void>>(new Map());
  const reconnectTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const reconnectAttemptsRef = useRef(0);

  // Build WebSocket URL
  const getWebSocketUrl = useCallback(() => {
    return buildWsUrl(`/api/v1/ws/steps/${sessionId}`);
  }, [sessionId]);

  // Generate unique message ID
  const generateId = () => `msg-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;

  // Send message and await response
  const sendMessage = useCallback(async (message: Partial<RunnerMessage>): Promise<RunnerResponse> => {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      throw new Error('WebSocket not connected');
    }

    const id = message.id || generateId();
    const fullMessage: RunnerMessage = {
      ...message,
      type: message.type || '',
      id,
      timestamp: Date.now(),
      sessionId,
    };

    return new Promise((resolve, reject) => {
      // Set timeout for response
      const timeout = setTimeout(() => {
        pendingRequests.current.delete(id);
        reject(new Error(`Request timeout: ${message.type}`));
      }, 30000);

      // Store resolver
      pendingRequests.current.set(id, (response) => {
        clearTimeout(timeout);
        pendingRequests.current.delete(id);
        resolve(response);
      });

      // Send message
      wsRef.current!.send(JSON.stringify(fullMessage));
    });
  }, [sessionId]);

  // Handle incoming messages
  const handleMessage = useCallback((event: MessageEvent) => {
    try {
      const message = JSON.parse(event.data);

      // Check if this is a response to a pending request
      if (message.id && pendingRequests.current.has(message.id)) {
        const resolver = pendingRequests.current.get(message.id)!;
        resolver(message as RunnerResponse);
        return;
      }

      // Convert protocol messages to legacy format for compatibility
      const legacyMessage = convertToLegacyFormat(message);
      onMessage?.(legacyMessage);
    } catch (err) {
      console.error('Failed to parse WebSocket message:', err);
    }
  }, [onMessage]);

  // Connect WebSocket
  const connect = useCallback(() => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      return;
    }

    const wsUrl = getWebSocketUrl();
    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    ws.onopen = () => {
      setIsConnected(true);
      setError(null);
      reconnectAttemptsRef.current = 0;
      onConnect?.();
    };

    ws.onmessage = handleMessage;

    ws.onerror = (event) => {
      console.error('[Unified WS] Error:', event);
      setError('WebSocket error');
    };

    ws.onclose = () => {
      setIsConnected(false);
      wsRef.current = null;
      onDisconnect?.();

      // Clear pending requests
      pendingRequests.current.forEach((resolver) => {
        resolver({
          id: '',
          type: 'error',
          timestamp: Date.now(),
          success: false,
          error: 'Connection closed',
        });
      });
      pendingRequests.current.clear();

      // Attempt reconnection
      if (reconnectAttemptsRef.current < 5) {
        reconnectAttemptsRef.current++;
        const delay = Math.min(1000 * Math.pow(2, reconnectAttemptsRef.current), 10000);
        reconnectTimeoutRef.current = setTimeout(connect, delay);
      }
    };
  }, [getWebSocketUrl, handleMessage, onConnect, onDisconnect]);

  // Connect on mount
  useEffect(() => {
    connect();

    return () => {
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
      }
      if (wsRef.current) {
        wsRef.current.close();
      }
    };
  }, [connect]);

  // Execute step
  const executeStep = useCallback(async (step: any) => {
    const response = await sendMessage({
      type: 'runner.executeStep',
      id: step.id || generateId(),
      step: {
        type: step.type,
        payload: step.payload || step,
        description: step.description,
      },
    });

    // Convert response to legacy format
    return {
      event: 'command_status',
      actionId: response.data?.actionId || response.id,
      status: response.data?.status || (response.success ? 'passed' : 'failed'),
      error: response.error || response.data?.error,
      storedVars: response.data?.storedVars,
      timing: response.data?.timing,
    };
  }, [sendMessage]);

  // Control methods
  const startScreencast = useCallback(async () => {
    await sendMessage({
      type: 'runner.startScreencast',
      format: 'webp',
      quality: 80,
      maxWidth: 1440,
      maxHeight: 900,
    });
  }, [sendMessage]);

  const stopScreencast = useCallback(async () => {
    await sendMessage({
      type: 'runner.stopScreencast',
    });
  }, [sendMessage]);

  const navigate = useCallback(async (url: string) => {
    await sendMessage({
      type: 'runner.navigate',
      url,
    });
  }, [sendMessage]);

  const highlightElement = useCallback(async (selector: string) => {
    await sendMessage({
      type: 'runner.highlightElement',
      selector,
      duration: 2000,
      color: '#ff0000',
    });
  }, [sendMessage]);

  return {
    isConnected,
    error,
    sendMessage,
    executeStep,
    startScreencast,
    stopScreencast,
    navigate,
    highlightElement,
    wsRef,
  };
}

// Convert protocol format to legacy format for backward compatibility
function convertToLegacyFormat(message: any): any {
  const typeMapping: Record<string, string> = {
    'runner.screencastFrame': 'frame',
    'runner.domSnapshot': 'domSnapshot',
    'runner.consoleMessage': 'log',
    'runner.networkEvent': 'network',
    'runner.stepResult': 'command_status',
    'recording_event': 'recording_event',
  };

  const legacyType = typeMapping[message.type];
  if (!legacyType) {
    return message;
  }

  switch (message.type) {
    case 'runner.screencastFrame':
      return {
        event: 'frame',
        data: message.data,
        metadata: message.metadata,
        timestamp: message.timestamp,
      };

    case 'runner.domSnapshot':
      return {
        event: 'domSnapshot',
        html: message.html,
        url: message.url,
        timestamp: message.timestamp,
      };

    case 'runner.consoleMessage':
      return {
        event: 'log',
        level: message.level,
        text: message.text,
        args: message.args,
        timestamp: message.timestamp,
      };

    case 'runner.networkEvent':
      return {
        event: 'network',
        ...message,
      };

    case 'runner.stepResult':
      return {
        event: 'command_status',
        actionId: message.actionId,
        status: message.status,
        error: message.error,
        storedVars: message.storedVars,
        timing: message.timing,
      };

    case 'recording_event':
      return {
        event: 'recording_event',
        data: message.data,
        timestamp: message.timestamp,
      };

    default:
      return message;
  }
}
