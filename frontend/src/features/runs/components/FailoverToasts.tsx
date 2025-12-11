import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { createWebSocket } from '@/shared/api/websocket';

interface FailoverToastEvent {
  type: 'failover_started' | 'failover_complete';
  failed_run_id: string;
  test_name?: string;
  new_run_id?: string;
  success?: boolean;
  error?: string;
  attempt_number?: number;
}

export function FailoverToasts() {
  const router = useRouter();

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      try {
        const data = JSON.parse(event.data) as FailoverToastEvent;

        if (data.type === 'failover_started') {
          toast("AI Failover Activated", {
            description: `We're automatically creating an improved version of ${data.test_name || 'your test'}`,
          });
        } else if (data.type === 'failover_complete') {
          if (data.success && data.new_run_id) {
            toast.success("Test Successfully Regenerated!", {
              description: `${data.test_name || 'Your test'} has been fixed and is now passing`,
              action: {
                label: "View Results",
                onClick: () => router.push(`/results/runs/${data.new_run_id}/debug`),
              },
            });
          } else {
            const isMaxAttempts = data.error?.includes('Max regeneration attempts');

            toast.error(isMaxAttempts ? "AI Failover Limit Reached" : "AI Failover Failed", {
              description: data.error || `We couldn't automatically fix ${data.test_name || 'this test'}`,
              action: {
                label: "View Details",
                onClick: () => router.push(`/results/runs/${data.failed_run_id}/debug`),
              },
            });
          }
        }
      } catch (error) {
        console.error('Error parsing failover toast event:', error);
      }
    };

    // Create WebSocket connection for failover events
    const { disconnect } = createWebSocket('/api/v1/ws/events', {
      onMessage: handleMessage,
    });

    return () => {
      disconnect();
    };
  }, [router]);

  return null;
}
