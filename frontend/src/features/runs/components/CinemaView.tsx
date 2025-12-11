'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  List,
  Terminal,
  ChevronLeft
} from 'lucide-react';
import {
  Button,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Separator,
} from '@/shared/ui';
import { cn } from '@/lib/utils';
import { useReplayManifest } from '../hooks';
import { useFramePlayback } from '../hooks/useFramePlayback';
import { FramePlayer } from './FramePlayer';
import { TimelineRuler } from './TimelineRuler';
import { ConsoleStream } from './ConsoleStream';
import { BasicLoader } from '@/shared/ui/loader';

interface CinemaViewProps {
  runId: string;
}

export function CinemaView({ runId }: CinemaViewProps) {
  const router = useRouter();
  const { data: manifest, isLoading } = useReplayManifest(runId);

  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState('1');
  const [showStepOverlay, setShowStepOverlay] = useState(true);
  const [showConsole, setShowConsole] = useState(false);

  const {
    currentFrame,
    currentTime,
    totalDuration,
    frameCount,
    seek,
    currentStep
  } = useFramePlayback(runId, {
    isPlaying,
    speed: parseFloat(playbackSpeed)
  });

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyPress = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        e.preventDefault();
        setIsPlaying(prev => !prev);
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        seek(Math.max(0, currentTime - 5000)); // Go back 5 seconds
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        seek(Math.min(totalDuration, currentTime + 5000)); // Go forward 5 seconds
      } else if (e.code === 'Escape') {
        router.push(`/results/runs/${runId}`);
      }
    };

    window.addEventListener('keydown', handleKeyPress);
    return () => window.removeEventListener('keydown', handleKeyPress);
  }, [currentTime, totalDuration, seek, router, runId]);

  const togglePlay = () => setIsPlaying(prev => !prev);

  const skipBackward = () => {
    // Go to previous step
    const prevStep = manifest?.steps.slice().reverse().find(
      step => new Date(step.startTime).getTime() < currentTime
    );
    if (prevStep) {
      seek(new Date(prevStep.startTime).getTime());
    } else {
      seek(0);
    }
  };

  const skipForward = () => {
    // Go to next step
    const nextStep = manifest?.steps.find(
      step => new Date(step.startTime).getTime() > currentTime
    );
    if (nextStep) {
      seek(new Date(nextStep.startTime).getTime());
    } else {
      seek(totalDuration);
    }
  };

  if (isLoading || !manifest || !manifest.hasFrames) {
    return (
      <div className="h-screen bg-black flex items-center justify-center">
        <div className="text-center text-white">
          {isLoading ? (
            <>
              <BasicLoader size={32} className="mx-auto" />
              <p className="mt-2 text-sm">Loading replay data...</p>
            </>
          ) : (
            <p>No replay data available for this run</p>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen bg-black flex flex-col">
      {/* Top Bar */}
      <div className="absolute top-0 left-0 right-0 z-20 p-4 bg-gradient-to-b from-black/80 to-transparent">
        <div className="flex items-center justify-between">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => router.push(`/results/runs/${runId}`)}
            className="text-white hover:text-white/80"
          >
            <ChevronLeft className="w-4 h-4 mr-1" />
            Back to Debug View
          </Button>

          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setShowStepOverlay(prev => !prev)}
              className={cn(
                "text-white/60 hover:text-white",
                showStepOverlay && "text-white bg-white/20"
              )}
              title="Toggle step overlay"
            >
              <List className="w-4 h-4" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setShowConsole(prev => !prev)}
              className={cn(
                "text-white/60 hover:text-white",
                showConsole && "text-white bg-white/20"
              )}
              title="Toggle console"
            >
              <Terminal className="w-4 h-4" />
            </Button>
          </div>
        </div>
      </div>

      {/* Video Player Area */}
      <div className="flex-1 relative">
        {/* Frame Display */}
        <FramePlayer
          runId={runId}
          frameNumber={currentFrame}
          className="w-full h-full object-contain"
        />

        {/* Step Overlay */}
        {showStepOverlay && currentStep && (
          <div className="absolute top-20 left-4 bg-black/80 backdrop-blur rounded-lg p-4 max-w-sm">
            <div className="flex items-center gap-2 mb-2">
              <div className={cn(
                "w-8 h-8 rounded-full flex items-center justify-center text-xs font-medium",
                currentStep.status === 'passed' && "bg-green-500/20 text-green-400",
                currentStep.status === 'failed' && "bg-red-500/20 text-red-400"
              )}>
                {manifest.steps.findIndex(s => s.stepId === currentStep.stepId) + 1}
              </div>
              <div className="flex-1">
                <h3 className="text-white font-medium text-sm">{currentStep.type}</h3>
                <p className="text-white/60 text-xs">Step #{currentStep.stepId}</p>
              </div>
            </div>
            {currentStep.status === 'failed' && (
              <p className="text-red-400 text-xs mt-2">
                Failed: {currentStep.error || 'Unknown error'}
              </p>
            )}
          </div>
        )}

        {/* Side Console Panel */}
        {showConsole && (
          <div className="absolute top-0 right-0 w-96 h-full bg-black/90 backdrop-blur border-l border-white/10">
            <div className="p-4 border-b border-white/10">
              <h3 className="text-white font-medium">Console Output</h3>
            </div>
            <ConsoleStream
              runId={runId}
              currentTime={currentTime}
              className="h-[calc(100%-60px)]"
            />
          </div>
        )}
      </div>

      {/* Controls & Timeline */}
      <div className="h-48 bg-zinc-900 border-t border-zinc-800">
        {/* Playback Controls */}
        <div className="flex items-center justify-center gap-4 p-4">
          <Button
            variant="ghost"
            size="icon"
            onClick={skipBackward}
            className="text-white hover:text-white hover:bg-white/10"
          >
            <SkipBack className="w-4 h-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={togglePlay}
            className="text-white hover:text-white hover:bg-white/10 w-12 h-12"
          >
            {isPlaying ? <Pause className="w-6 h-6" /> : <Play className="w-6 h-6" />}
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={skipForward}
            className="text-white hover:text-white hover:bg-white/10"
          >
            <SkipForward className="w-4 h-4" />
          </Button>

          <Separator orientation="vertical" className="h-6 bg-white/20" />

          <Select value={playbackSpeed} onValueChange={setPlaybackSpeed}>
            <SelectTrigger className="w-20 bg-transparent border-white/20 text-white">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="0.25">0.25x</SelectItem>
              <SelectItem value="0.5">0.5x</SelectItem>
              <SelectItem value="1">1x</SelectItem>
              <SelectItem value="2">2x</SelectItem>
              <SelectItem value="4">4x</SelectItem>
            </SelectContent>
          </Select>

          <span className="text-white/60 text-sm ml-4">
            Frame {currentFrame} / {frameCount}
          </span>
        </div>

        {/* Multi-Track Timeline */}
        <TimelineRuler
          duration={totalDuration}
          currentTime={currentTime}
          steps={manifest.steps.map(step => ({
            stepId: step.stepId,
            type: step.type,
            status: step.status,
            startTime: step.startTime.toISOString(),
            endTime: step.endTime.toISOString(),
            duration: step.duration
          }))}
          onSeek={seek}
          className="px-4"
        />
      </div>
    </div>
  );
}
