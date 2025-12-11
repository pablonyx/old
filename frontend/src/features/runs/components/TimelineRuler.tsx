'use client';

import React, { useRef, useCallback } from 'react';
import { cn } from '@/lib/utils';

interface TimelineStep {
  stepId: string;
  type: string;
  status: string;
  startTime: string;
  endTime: string;
  duration: number;
}

interface TimelineRulerProps {
  duration: number; // Total duration in ms
  currentTime: number; // Current playhead position in ms
  steps: TimelineStep[];
  onSeek: (time: number) => void;
  className?: string;
}

export function TimelineRuler({
  duration,
  currentTime,
  steps,
  onSeek,
  className
}: TimelineRulerProps) {
  const timelineRef = useRef<HTMLDivElement>(null);

  const handleClick = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (!timelineRef.current) return;

    const rect = timelineRef.current.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const progress = x / rect.width;
    const newTime = progress * duration;

    onSeek(Math.max(0, Math.min(newTime, duration)));
  }, [duration, onSeek]);

  const formatTime = (ms: number) => {
    const seconds = Math.floor(ms / 1000);
    const minutes = Math.floor(seconds / 60);
    const remainingSeconds = seconds % 60;
    return `${minutes}:${remainingSeconds.toString().padStart(2, '0')}`;
  };

  const progressPercent = (currentTime / duration) * 100;

  return (
    <div className={cn("space-y-2", className)}>
      {/* Time display */}
      <div className="flex items-center justify-between text-xs text-white/60">
        <span>{formatTime(currentTime)}</span>
        <span>{formatTime(duration)}</span>
      </div>

      {/* Timeline tracks */}
      <div className="space-y-1">
        {/* Step track */}
        <div
          ref={timelineRef}
          className="relative h-12 bg-zinc-800 rounded cursor-pointer overflow-hidden"
          onClick={handleClick}
        >
          {/* Step blocks */}
          {steps.map((step, index) => {
            const startPercent = (new Date(step.startTime).getTime() / duration) * 100;
            const widthPercent = (step.duration / duration) * 100;

            return (
              <div
                key={step.stepId}
                className={cn(
                  "absolute h-full border-l border-r border-zinc-700",
                  step.status === 'passed' && "bg-green-600/20",
                  step.status === 'failed' && "bg-red-600/20",
                  step.status === 'error' && "bg-red-600/30"
                )}
                style={{
                  left: `${startPercent}%`,
                  width: `${widthPercent}%`
                }}
                title={`Step ${index + 1}: ${step.type}`}
              >
                <span className="absolute top-1 left-1 text-[10px] text-white/60">
                  {index + 1}
                </span>
              </div>
            );
          })}

          {/* Playhead */}
          <div
            className="absolute top-0 h-full w-0.5 bg-white pointer-events-none"
            style={{ left: `${progressPercent}%` }}
          >
            <div className="absolute -top-1 -left-1.5 w-3 h-3 bg-white rounded-full" />
          </div>
        </div>

        {/* Progress bar (simplified view) */}
        <div
          className="relative h-2 bg-zinc-800 rounded cursor-pointer overflow-hidden"
          onClick={handleClick}
        >
          <div
            className="h-full bg-white/20 transition-all"
            style={{ width: `${progressPercent}%` }}
          />
        </div>
      </div>
    </div>
  );
}
