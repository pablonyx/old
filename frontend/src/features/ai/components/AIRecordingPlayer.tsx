'use client';

import { useEffect, useState } from 'react';
import { Loader2, AlertCircle } from 'lucide-react';
// Note: You'll need to install rrweb-player for this component
// import rrwebPlayer from 'rrweb-player';
// import 'rrweb-player/dist/style.css';

interface AIRecordingPlayerProps {
  jobId: string;
  className?: string;
  timeline?: Array<{
    timestamp: string;
    description: string;
  }>;
}

export function AIRecordingPlayer({ jobId, className, timeline }: AIRecordingPlayerProps) {
  const [recordingUrl, setRecordingUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function fetchRecordingUrl() {
      try {
        const response = await fetch(`/api/v1/ai/draft-tests/${jobId}/recording`);
        if (!response.ok) {
          throw new Error('Recording not found');
        }

        const data = await response.json();
        setRecordingUrl(data.url);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load recording');
      } finally {
        setLoading(false);
      }
    }

    fetchRecordingUrl();
  }, [jobId]);

  useEffect(() => {
    if (!recordingUrl || !document.getElementById(`rrweb-player-${jobId}`)) return;

    async function loadRecording() {
      try {
        // Fetch the recording events
        const response = await fetch(recordingUrl!);
        const eventsText = await response.text();

        // Parse NDJSON format
        const events = eventsText
          .split('\n')
          .filter(line => line.trim())
          .map(line => JSON.parse(line));

        // Initialize rrweb player
        // Note: This assumes rrweb-player is installed
        // const player = new rrwebPlayer({
        //   target: document.getElementById(`rrweb-player-${jobId}`)!,
        //   props: {
        //     events,
        //     width: 1440,
        //     height: 900,
        //     showController: true,
        //     speedOption: [1, 2, 4, 8],
        //     skipInactive: true,
        //     showDebug: false,
        //   },
        // });

        // For now, show a placeholder since rrweb-player needs to be installed
        const container = document.getElementById(`rrweb-player-${jobId}`);
        if (container) {
          container.innerHTML = `
            <div style="display: flex; align-items: center; justify-center; height: 100%; background: #f3f4f6; color: #6b7280;">
              <div style="text-align: center;">
                <svg style="width: 48px; height: 48px; margin: 0 auto 16px;" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664z"></path>
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z"></path>
                </svg>
                <p style="font-size: 14px; margin-bottom: 8px;">Recording available</p>
                <p style="font-size: 12px; opacity: 0.7;">${events.length} events captured</p>
              </div>
            </div>
          `;
        }
      } catch (err) {
        setError('Failed to load recording data');
        console.error('Recording load error:', err);
      }
    }

    loadRecording();
  }, [recordingUrl, jobId]);

  if (loading) {
    return (
      <div className={`flex items-center justify-center bg-gray-100 ${className}`}>
        <Loader2 className="h-6 w-6 animate-spin text-gray-400" />
      </div>
    );
  }

  if (error) {
    return (
      <div className={`flex flex-col items-center justify-center bg-gray-100 gap-2 ${className}`}>
        <AlertCircle className="h-6 w-6 text-gray-400" />
        <p className="text-sm text-gray-500">{error}</p>
      </div>
    );
  }

  return (
    <div className={className}>
      <div id={`rrweb-player-${jobId}`} style={{ width: '100%', height: '100%' }} />
      {timeline && timeline.length > 0 && (
        <div className="mt-4 border-t pt-4">
          <h4 className="text-sm font-medium mb-2">Timeline</h4>
          <div className="space-y-1 max-h-32 overflow-y-auto">
            {timeline.map((event, index) => (
              <div key={index} className="flex items-center gap-2 text-xs">
                <span className="text-muted-foreground">
                  {new Date(event.timestamp).toLocaleTimeString()}
                </span>
                <span>{event.description}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
