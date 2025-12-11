import { useState, useEffect, useRef, useCallback } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchFrameManifest, fetchTimeline } from '../api';

interface PlaybackOptions {
  isPlaying: boolean;
  speed: number;
}


interface TimelineEntry {
  timestamp: number;
  frameNumber: number;
  type: string;
  data: any;
}


export function useFramePlayback(runId: string, options: PlaybackOptions) {
  const [currentTime, setCurrentTime] = useState(0);
  const [currentFrame, setCurrentFrame] = useState(0);
  const animationFrameRef = useRef<number | undefined>(undefined);
  const lastUpdateTimeRef = useRef<number | undefined>(undefined);

  // Fetch frame manifest
  const { data: frameManifest } = useQuery({
    queryKey: ['frame-manifest', runId],
    queryFn: () => fetchFrameManifest(runId),
    staleTime: Infinity, // Frame data doesn't change
  });

  // Fetch timeline data
  const { data: timeline } = useQuery({
    queryKey: ['timeline', runId],
    queryFn: () => fetchTimeline(runId),
    staleTime: Infinity,
  });

  // Calculate current step based on timeline
  const currentStep = timeline?.entries
    ?.filter((entry: TimelineEntry) => entry.type === 'step_start' && entry.timestamp <= currentTime)
    .pop()?.data;

  const totalDuration = frameManifest?.duration || 0;
  const frameCount = frameManifest?.totalFrames || 0;
  const frameRate = frameManifest?.frameRate || 30;

  // Convert time to frame number
  const timeToFrame = useCallback((time: number) => {
    if (!frameManifest) return 0;
    const progress = time / totalDuration;
    return Math.floor(progress * frameCount);
  }, [frameManifest, totalDuration, frameCount]);

  // Seek to specific time
  const seek = useCallback((time: number) => {
    const clampedTime = Math.max(0, Math.min(time, totalDuration));
    setCurrentTime(clampedTime);
    setCurrentFrame(timeToFrame(clampedTime));
  }, [totalDuration, timeToFrame]);

  // Playback loop
  useEffect(() => {
    if (!options.isPlaying || currentTime >= totalDuration) {
      return;
    }

    const animate = (timestamp: number) => {
      if (!lastUpdateTimeRef.current) {
        lastUpdateTimeRef.current = timestamp;
      }

      const deltaTime = timestamp - lastUpdateTimeRef.current;
      const scaledDelta = deltaTime * options.speed;

      const newTime = Math.min(currentTime + scaledDelta, totalDuration);
      setCurrentTime(newTime);
      setCurrentFrame(timeToFrame(newTime));

      lastUpdateTimeRef.current = timestamp;

      if (newTime < totalDuration) {
        animationFrameRef.current = requestAnimationFrame(animate);
      }
    };

    animationFrameRef.current = requestAnimationFrame(animate);

    return () => {
      if (animationFrameRef.current !== undefined) {
        cancelAnimationFrame(animationFrameRef.current);
      }
      lastUpdateTimeRef.current = undefined;
    };
  }, [options.isPlaying, options.speed, currentTime, totalDuration, timeToFrame]);

  return {
    currentFrame,
    currentTime,
    totalDuration,
    frameCount,
    seek,
    currentStep,
    frameRate,
    timeline: timeline?.entries || []
  };
}
