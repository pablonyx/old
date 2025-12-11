'use client';

import { useState, useEffect, useRef, forwardRef, useImperativeHandle, useCallback } from 'react';
import { Play, Pause, SkipBack, SkipForward } from 'lucide-react';
import { Button } from '@shared/ui/button';
import { Slider } from '@shared/ui/slider';
import { useFrameLoader } from '../hooks/useFrameLoader';
import { BasicLoader } from '@/shared/ui/loader';

export interface FramePlayerHandle {
  play: () => void;
  pause: () => void;
  seekStep: (stepId: string, timeline: any[]) => void;
  seekFrame: (frame: number) => void;
}

interface FramePlayerProps {
  runId: string;
  manifest: any; // FrameManifest type
  onTimeUpdate?: (frame: number) => void;
  className?: string;
}

export const FramePlayer = forwardRef<FramePlayerHandle, FramePlayerProps>(({
  runId,
  manifest,
  onTimeUpdate,
  className = ''
}, ref) => {
  const [currentFrame, setCurrentFrame] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const animationRef = useRef<number>(0);
  const [playbackSpeed, setPlaybackSpeed] = useState(1);
  const [isLoading, setIsLoading] = useState(false);

  const { loadFrame, preloadRange } = useFrameLoader(runId);

  // Internal frame change handler
  const handleFrameChange = useCallback((frame: number) => {
    setCurrentFrame(frame);
    onTimeUpdate?.(frame);
  }, [onTimeUpdate]);

  // Imperative handle
  useImperativeHandle(ref, () => ({
    play: () => setIsPlaying(true),
    pause: () => setIsPlaying(false),
    seekStep: (stepId: string, timeline: any[]) => {
      if (!timeline) return;
      const stepEntry = timeline.find(
        entry => entry.type === 'step_start' && entry.data?.stepId === stepId
      );
      if (stepEntry && typeof stepEntry.frameNumber === 'number') {
        handleFrameChange(stepEntry.frameNumber);
      }
    },
    seekFrame: (frame: number) => {
      handleFrameChange(Math.max(0, Math.min(frame, manifest.totalFrames - 1)));
    }
  }));

  // Render current frame
  useEffect(() => {
    const renderFrame = async () => {
      const canvas = canvasRef.current;
      if (!canvas) return;

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      try {
        setIsLoading(true);
        const img = new Image();
        img.onload = () => {
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          setIsLoading(false);
        };
        img.onerror = () => setIsLoading(false);

        const frameUrl = await loadFrame(currentFrame);
        img.src = frameUrl;
      } catch (error) {
        console.error('Error loading frame:', error);
        setIsLoading(false);
      }
    };

    renderFrame();

    // Preload upcoming frames
    const preloadStart = Math.max(0, currentFrame + 1);
    const preloadEnd = Math.min(manifest.totalFrames - 1, currentFrame + 30);
    preloadRange(preloadStart, preloadEnd);
  }, [currentFrame, loadFrame, preloadRange, manifest.totalFrames]);

  // Playback loop
  useEffect(() => {
    if (isPlaying) {
      let lastTime = performance.now();
      const frameDuration = (1000 / manifest.frameRate) / playbackSpeed;

      const animate = (currentTime: number) => {
        const delta = currentTime - lastTime;

        if (delta >= frameDuration) {
          const nextFrame = currentFrame + 1;
          if (nextFrame < manifest.totalFrames) {
            handleFrameChange(nextFrame);
            lastTime = currentTime;
          } else {
            setIsPlaying(false); // Stop at end
          }
        }

        if (isPlaying) {
          animationRef.current = requestAnimationFrame(animate);
        }
      };

      animationRef.current = requestAnimationFrame(animate);
    }

    return () => {
      if (animationRef.current) {
        cancelAnimationFrame(animationRef.current);
      }
    };
  }, [isPlaying, currentFrame, manifest, handleFrameChange, playbackSpeed]);

  const formatTime = (frameNumber: number) => {
    const totalSeconds = (frameNumber / manifest.frameRate);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = Math.floor(totalSeconds % 60);
    return `${minutes}:${seconds.toString().padStart(2, '0')}`;
  };

  const handleSeek = (value: number[]) => {
    handleFrameChange(value[0]);
  };

  const skipBackward = () => {
    handleFrameChange(Math.max(0, currentFrame - manifest.frameRate)); // Skip 1 second back
  };

  const skipForward = () => {
    handleFrameChange(Math.min(manifest.totalFrames - 1, currentFrame + manifest.frameRate)); // Skip 1 second forward
  };

  return (
    <div className={`flex-1 flex flex-col bg-gray-900 ${className}`}>
      {/* Frame Display */}
      <div className="flex-1 flex items-center justify-center p-4 relative">
        <canvas
          ref={canvasRef}
          width={1440}
          height={900}
          className="max-w-full max-h-full object-contain shadow-2xl bg-black"
        />

        {/* Loading Overlay */}
        {isLoading && (
          <div className="absolute inset-0 flex items-center justify-center bg-black bg-opacity-50">
            <BasicLoader size={32} color="#FFFFFF" />
          </div>
        )}
      </div>

      {/* Playback Controls */}
      <div className="p-4 bg-gray-800 text-white">
        {/* Timeline */}
        <div className="mb-4">
          <Slider
            value={[currentFrame]}
            onValueChange={handleSeek}
            max={manifest.totalFrames - 1}
            step={1}
            className="w-full"
          />
          <div className="flex justify-between text-xs text-gray-400 mt-1">
            <span>{formatTime(currentFrame)}</span>
            <span>{formatTime(manifest.totalFrames - 1)}</span>
          </div>
        </div>

        {/* Controls */}
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={skipBackward}
              className="text-white hover:bg-gray-700"
            >
              <SkipBack className="h-4 w-4" />
            </Button>

            <Button
              variant="ghost"
              size="sm"
              onClick={() => setIsPlaying(!isPlaying)}
              className="text-white hover:bg-gray-700"
            >
              {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
            </Button>

            <Button
              variant="ghost"
              size="sm"
              onClick={skipForward}
              className="text-white hover:bg-gray-700"
            >
              <SkipForward className="h-4 w-4" />
            </Button>
          </div>

          <div className="flex items-center space-x-4">
            {/* Speed Control */}
            <div className="flex items-center space-x-2">
              <span className="text-sm">Speed:</span>
              <select
                value={playbackSpeed}
                onChange={(e) => setPlaybackSpeed(Number(e.target.value))}
                className="bg-gray-700 text-white rounded px-2 py-1 text-sm"
              >
                <option value={0.25}>0.25x</option>
                <option value={0.5}>0.5x</option>
                <option value={1}>1x</option>
                <option value={1.5}>1.5x</option>
                <option value={2}>2x</option>
              </select>
            </div>

            {/* Frame Info */}
            <div className="text-sm text-gray-400">
              Frame {currentFrame + 1} / {manifest.totalFrames}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
});

FramePlayer.displayName = 'FramePlayer';
