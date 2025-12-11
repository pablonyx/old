'use client';

import { useState, useEffect } from 'react';
import { fetchAvailableProxies } from '../api/proxy';

interface ProxyStatus {
  available: boolean;
  proxies: Array<{
    proxy_id: string;
    connected_at: string;
    sessions: number;
    last_ping: string;
  }>;
  checking: boolean;
}

export function useProxyCheck() {
  const [status, setStatus] = useState<ProxyStatus>({
    available: false,
    proxies: [],
    checking: true
  });

  useEffect(() => {
    const checkProxies = async () => {
      try {
        const data = await fetchAvailableProxies();

        setStatus({
          available: data.proxies && data.proxies.length > 0,
          proxies: (data.proxies || []) as ProxyStatus['proxies'],
          checking: false
        });
      } catch (error) {
        console.error('[Proxy Check] Failed to check proxy availability:', error);
        setStatus({
          available: false,
          proxies: [],
          checking: false
        });
      }
    };

    // Check immediately
    checkProxies();

    // Check periodically to detect new proxy connections
    const interval = setInterval(checkProxies, 5000);

    return () => clearInterval(interval);
  }, []);

  return status;
}
