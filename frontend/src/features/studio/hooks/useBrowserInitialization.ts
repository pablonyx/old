import { useState, useEffect, useCallback } from 'react';

export type BrowserInitStatus =
  | 'provisioning'
  | 'connecting'
  | 'navigating'
  | 'authenticating'
  | 'ready'
  | 'error';

interface BrowserInitState {
  status: BrowserInitStatus;
  message?: string;
  authProgress?: {
    current: number;
    total: number;
  };
  error?: string;
  url?: string;
}

interface BrowserInitEvent {
  type: string;
  data: any;
  timestamp: string;
}

export function useBrowserInitialization() {
  const [state, setState] = useState<BrowserInitState>({
    status: 'provisioning'
  });

  // Handle browser initialization events
  const handleBrowserInitEvent = useCallback((event: CustomEvent<BrowserInitEvent>) => {
    const { type, data } = event.detail;

    switch (type) {
      case 'navigation_complete':
        setState(prev => ({
          ...prev,
          status: prev.status === 'authenticating' ? 'authenticating' : 'ready',
          url: data.url,
          message: `Navigated to ${data.url}`
        }));
        break;

      case 'navigation_failed':
        setState({
          status: 'error',
          error: data.reason || 'Navigation failed',
          url: data.url
        });
        break;

      case 'auth_validated':
        setState(prev => ({
          ...prev,
          status: 'ready',
          message: 'Authentication validated from cache'
        }));
        break;

      case 'auth_started':
        setState(prev => ({
          ...prev,
          status: 'authenticating',
          authProgress: {
            current: 0,
            total: data.total_steps
          },
          message: 'Running authentication module...'
        }));
        break;

      case 'auth_progress':
        setState(prev => ({
          ...prev,
          authProgress: {
            current: data.current,
            total: data.total
          },
          message: `Authentication step ${data.current} of ${data.total}`
        }));
        break;

      case 'auth_completed':
        setState(prev => ({
          ...prev,
          status: 'ready',
          authProgress: undefined,
          message: 'Authentication completed successfully'
        }));
        break;

      case 'auth_failed':
        setState({
          status: 'error',
          error: `Authentication failed at step ${data.step}: ${data.reason}`,
          authProgress: undefined
        });
        break;

      case 'browser_ready':
        setState({
          status: 'ready',
          url: data.url,
          message: 'Browser ready'
        });
        break;

      case 'initialization_error':
        setState({
          status: 'error',
          error: data.error || 'Browser initialization failed'
        });
        break;
    }
  }, []);

  // Listen for browser init events
  useEffect(() => {
    window.addEventListener('studio:browserInitEvent', handleBrowserInitEvent as EventListener);

    return () => {
      window.removeEventListener('studio:browserInitEvent', handleBrowserInitEvent as EventListener);
    };
  }, [handleBrowserInitEvent]);

  // Reset state when provisioning starts
  const reset = useCallback(() => {
    setState({
      status: 'provisioning'
    });
  }, []);

  // Update status when WebSocket connects
  const onWebSocketConnected = useCallback(() => {
    setState(prev => {
      if (prev.status === 'provisioning') {
        return {
          ...prev,
          status: 'connecting',
          message: 'Connected, initializing browser...'
        };
      }
      return prev;
    });
  }, []);

  return {
    ...state,
    reset,
    onWebSocketConnected
  };
}
