import { useState, useEffect, useCallback } from 'react';
import { toast } from 'sonner';

export interface LocalRunnerStatus {
  available: boolean;
  version?: string;
  capabilities?: {
    recording: boolean;
    screenshot: boolean;
    video: boolean;
    networkCapture: boolean;
  };
  error?: string;
}

export function useLocalRunner() {
  const [status, setStatus] = useState<LocalRunnerStatus>({ available: false });
  const [checking, setChecking] = useState(true);

  const checkLocalRunner = useCallback(async () => {
    try {
      const response = await fetch('http://localhost:9223/health', {
        signal: AbortSignal.timeout(1000)
      });

      if (response.ok) {
        const data = await response.json();
        setStatus({
          available: true,
          version: data.version,
          capabilities: data.capabilities
        });
      } else {
        setStatus({ available: false, error: 'Invalid response' });
      }
    } catch {
      setStatus({ available: false, error: 'Not running' });
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    checkLocalRunner();

    // Re-check every 5 seconds
    const interval = setInterval(checkLocalRunner, 5000);
    return () => clearInterval(interval);
  }, [checkLocalRunner]);

  const promptInstall = useCallback(() => {
    toast.error('Local runner not detected', {
      description: 'Install and start the local runner to test localhost URLs',
      action: {
        label: 'View Instructions',
        onClick: () => window.open('/docs/local-runner', '_blank')
      }
    });
  }, []);

  return { status, checking, checkLocalRunner, promptInstall };
}
