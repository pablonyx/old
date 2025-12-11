import { useEffect, useRef, useState } from 'react';

export interface RunnerEvent {
  event: string;
  [key: string]: any;
}

export function useRunEvents(
  runId: string | undefined,
  onEvent: (evt: RunnerEvent) => void,
) {
  const esRef = useRef<EventSource | null>(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!runId) return;

    const url = `${process.env.NEXT_PUBLIC_API_BASE || ''}/runs/${runId}/events`;
    const es = new EventSource(url);
    esRef.current = es;

    es.onmessage = (e) => {
      try {
        const evt: RunnerEvent = JSON.parse(e.data);
        onEvent(evt);

      } catch {
        console.error('Malformed JSON');
        // ignore malformed JSON
      }
    };

    es.onerror = () => {
      es.close();
      // trigger reconnection with backoff
      setTimeout(() => setRetry(r => r + 1), 2000);
    };

    return () => {
      es.close();
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runId, retry]);
}
