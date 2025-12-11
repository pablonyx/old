'use client';

import { forwardRef, useImperativeHandle, useRef } from 'react';
import { ReplayPlayerHandle as RrwebHandle, ReplayPlayer } from './ReplayPlayer';
import { FramePlayer, FramePlayerHandle } from './FramePlayer';

// Types
export interface PlayerHandle {
  play(): void;
  pause(): void;
  seekStep(stepId: string): void;
  readonly currentStepId: string | null;
}

interface UniversalReplayPlayerProps {
  events?: any[];
  frameManifest?: any;
  timeline: any[];
  runId: string;
  onStepChange?: (stepId: string | null) => void;
  className?: string;
}

type PlaybackMode = 'rrweb' | 'frames';

// Component
export const UniversalReplayPlayer = forwardRef<PlayerHandle, UniversalReplayPlayerProps>(
  ({ events, frameManifest, timeline, runId, onStepChange, className = '' }, ref) => {
    // Refs
    const rrwebPlayerRef = useRef<RrwebHandle>(null);
    const framePlayerRef = useRef<FramePlayerHandle>(null);
    const currentStepRef = useRef<string | null>(null);

    // Determine playback mode
    const playbackMode: PlaybackMode = events?.length ? 'rrweb' : 'frames';
    const activePlayerRef = playbackMode === 'rrweb' ? rrwebPlayerRef : framePlayerRef;

    // Handlers
    const handleTimeUpdate = (currentTime: number) => {
      const timeKey = playbackMode === 'rrweb' ? 'rrTime' : 'frameNumber';

      const latestStep = timeline
        .filter(entry => entry.type === 'step_start' && entry[timeKey] <= currentTime)
        .pop();

      const stepId = latestStep?.data?.stepId ?? null;

      if (stepId !== currentStepRef.current) {
        currentStepRef.current = stepId;
        onStepChange?.(stepId);
      }
    };

    // Imperative API
    useImperativeHandle(ref, () => ({
      play() {
        activePlayerRef.current?.play();
      },

      pause() {
        activePlayerRef.current?.pause();
      },

      seekStep(stepId: string) {
        if (playbackMode === 'rrweb') {
          rrwebPlayerRef.current?.seekStep(stepId);
        } else {
          framePlayerRef.current?.seekStep(stepId, timeline);
        }
      },

      get currentStepId() {
        return currentStepRef.current;
      }
    }), [playbackMode, timeline, activePlayerRef]);

    // Render
    if (playbackMode === 'rrweb' && events) {
      return (
        <div className={`h-full w-full ${className}`}>
          <ReplayPlayer
            ref={rrwebPlayerRef}
            events={events}
            timeline={timeline}
            onTimeUpdate={handleTimeUpdate}
            className="h-full w-full"
          />
        </div>
      );
    }

    if (playbackMode === 'frames' && frameManifest) {
      return (
        <div className={`h-full w-full ${className}`}>
          <FramePlayer
            ref={framePlayerRef}
            runId={runId}
            manifest={frameManifest}
            onTimeUpdate={handleTimeUpdate}
            className="h-full w-full"
          />
        </div>
      );
    }

    // Fallback (should not happen with proper data)
    return (
      <div className={`h-full w-full flex items-center justify-center ${className}`}>
        <p className="text-gray-500">No replay data available</p>
      </div>
    );
  }
);

UniversalReplayPlayer.displayName = 'UniversalReplayPlayer';
