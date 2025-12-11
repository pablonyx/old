/**
 * Builds a WebSocket URL with the proper protocol and host
 */
export const buildWebSocketUrl = (endpoint: string): string => {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const host = window.location.host;
  return `${protocol}//${host}${endpoint.startsWith('/') ? endpoint : `/${endpoint}`}`;
};

/**
 * Creates a WebSocket connection with auto-reconnect capability
 */
export const createWebSocket = (
  endpoint: string,
  options: {
    onOpen?: (ws: WebSocket) => void;
    onMessage?: (event: MessageEvent) => void;
    onClose?: (event: CloseEvent) => void;
    onError?: (event: Event) => void;
    autoReconnect?: boolean;
    maxReconnectAttempts?: number;
  } = {}
) => {
  const {
    onOpen,
    onMessage,
    onClose,
    onError,
    autoReconnect = true,
    maxReconnectAttempts = 5
  } = options;

  let reconnectAttempts = 0;
  let wsInstance: WebSocket | null = null;

  const connect = () => {
    const url = buildWebSocketUrl(endpoint);
    const ws = new WebSocket(url);

    ws.onopen = () => {
      reconnectAttempts = 0;
      onOpen?.(ws);
    };

    ws.onmessage = (event) => {
      onMessage?.(event);
    };

    ws.onclose = (event) => {
      onClose?.(event);
      if (autoReconnect && reconnectAttempts < maxReconnectAttempts) {
        reconnectAttempts++;
        const delay = Math.min(1000 * reconnectAttempts, 5000);
        setTimeout(connect, delay);
      }
    };

    ws.onerror = (event) => {
      onError?.(event);
    };

    wsInstance = ws;
    return ws;
  };

  const disconnect = () => {
    if (wsInstance) {
      wsInstance.close();
      wsInstance = null;
    }
  };

  // Initial connection
  const ws = connect();

  return {
    socket: ws,
    disconnect
  };
};
