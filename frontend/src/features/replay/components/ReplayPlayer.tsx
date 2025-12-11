'use client';

import React, { useEffect, useRef, useImperativeHandle, forwardRef } from 'react';
import 'rrweb-player/dist/style.css';

interface ReplayPlayerProps {
  events: any[];
  timeline?: any[];
  onStepSelect?: (stepId: string) => void;
  onTimeUpdate?: (time: number) => void;
  className?: string;
}

export interface ReplayPlayerHandle {
  seekStep: (stepId: string) => void;
  seekTime: (timestamp: number) => void;
  play: () => void;
  pause: () => void;
}

export const ReplayPlayer = forwardRef<ReplayPlayerHandle, ReplayPlayerProps>(
  ({ events, timeline, onTimeUpdate, className = '' }, ref) => {
    const playerRef = useRef<any>(null);
    const containerRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
      const container = containerRef.current;
      if (!container || !events || events.length === 0) return;

      let cancelled = false;
      container.innerHTML = '';
      playerRef.current = null;

      import('rrweb-player').then(({ default: Player }) => {
        if (cancelled || !container) return;

        // Use fixed dimensions - the container will handle aspect ratio
        const width = 1440;
        const height = 900;


        playerRef.current = new Player({
          target: container,
          props: {
            events,
            width: Math.floor(width),
            height: Math.floor(height),
            autoPlay: false,
            showController: true,
            // Speed options
            speedOption: [1, 2, 4, 8],
            // Skip inactivity
            skipInactive: true,
            // Show debug info
            showDebug: false,
            // Enable interaction
            pauseAnimation: false,
            mouseTail: true,
            // Add padding to prevent edge cutoff
            insertStyleRules: [
              '.replayer-wrapper { padding: 0; box-sizing: border-box; width: 100%; height: 100%; }',
              '.rr-player { box-shadow: 0 1px 3px rgba(0,0,0,0.1); border-radius: 4px; overflow: hidden; width: 100% !important; height: 100% !important; }',
              '.rr-controller { border-radius: 0 0 4px 4px; }',
              '.rr-player__frame { width: 100% !important; height: 100% !important; }'
            ]
          },
        });

        // Add custom event listeners if needed
        playerRef.current.addEventListener('ui-update-current-time', (e: any) => {
          // Handle time updates
          const currentTime = e.detail?.currentTime || 0;
          onTimeUpdate?.(currentTime);
        });

        // Try to trigger a manual update to ensure the player recognizes the duration
        // This is a workaround for the 0:00-0:00 duration issue
        setTimeout(() => {
          if (playerRef.current && playerRef.current.getReplayer) {
            const replayer = playerRef.current.getReplayer();
            if (replayer) {
              // Force the player to recalculate duration
              try {
                replayer.play();
                setTimeout(() => replayer.pause(), 1);
              } catch (err) {
                console.warn('Failed to trigger duration update:', err);
              }
            }
          }
        }, 100);
      });

      return () => {
        cancelled = true;
        const player = playerRef.current;
        if (player) {
          try {
            player.destroy?.();
          } catch (err) {
            console.error('Error destroying player:', err);
          }
          playerRef.current = null;
        }
        if (container) {
          container.innerHTML = '';
        }
      };
    }, [events, onTimeUpdate]);

    // Handle container resize
    useEffect(() => {
      if (!playerRef.current || !containerRef.current) return;

      const resizeObserver = new ResizeObserver(() => {
        if (!containerRef.current || !playerRef.current) return;

        // Since we're using CSS aspect ratio, the container handles sizing
        // Just update the player if it supports dynamic resizing
        const containerRect = containerRef.current.getBoundingClientRect();
        if (playerRef.current.updateDimensions && containerRect.width > 0 && containerRect.height > 0) {
          playerRef.current.updateDimensions(
            Math.floor(containerRect.width),
            Math.floor(containerRect.height)
          );
        }
      });

      resizeObserver.observe(containerRef.current);

      return () => {
        resizeObserver.disconnect();
      };
    }, [events]);

    // Store pending seek request
    const pendingSeekRef = useRef<{ stepId: string } | null>(null);

    // Apply pending seek when player is ready
    useEffect(() => {
      if (playerRef.current && pendingSeekRef.current && timeline) {
        const { stepId } = pendingSeekRef.current;
        const marker = timeline?.find(
          e => e.type === 'step_start' && e.data?.stepId === stepId
        );

        if (marker && marker.rrTime !== undefined) {
          // Add a small delay to ensure player is fully initialized
          setTimeout(() => {
            if (playerRef.current) {
              playerRef.current.goto(marker.rrTime);
              pendingSeekRef.current = null;
            }
          }, 100);
        }
      }
    }, [timeline, events]); // Re-run when events change (player recreated)

    // Expose methods via ref
    useImperativeHandle(ref, () => ({
      seekStep: (stepId: string) => {
        // Store the seek request
        pendingSeekRef.current = { stepId };

        if (!playerRef.current || !timeline) {
          return;
        }

        // Find the step marker in timeline
        const marker = timeline?.find(
          e => e.type === 'step_start' && e.data?.stepId === stepId
        );

        if (marker && marker.rrTime !== undefined) {
          // Add a small delay to work around potential initialization issues
          setTimeout(() => {
            if (playerRef.current) {
              playerRef.current.goto(marker.rrTime);
              pendingSeekRef.current = null;
            }
          }, 100);
        }
      },
      seekTime: (timestamp: number) => {
        if (!playerRef.current) return;
        playerRef.current.goto(timestamp);
      },
      play: () => {
        if (!playerRef.current) return;
        playerRef.current.play();
      },
      pause: () => {
        if (!playerRef.current) return;
        playerRef.current.pause();
      }
    }), [timeline]);

    if (!events || events.length === 0) {
      return (
        <div className={`flex items-center justify-center h-full ${className}`}>
          <p className="text-muted-foreground">No recording data available</p>
        </div>
      );
    }

    return (
      <div className={`w-full h-full flex items-center justify-center overflow-hidden ${className}`}>
        <div
          ref={containerRef}
          className="rrweb-player-container relative bg-gray-900 rounded-lg shadow-lg"
          style={{
            aspectRatio: '1440 / 900',
            maxWidth: '100%',
            maxHeight: '100%',
            width: 'auto',
            height: 'auto',
          }}
        />
      </div>
    );
  }
);

ReplayPlayer.displayName = 'ReplayPlayer';
