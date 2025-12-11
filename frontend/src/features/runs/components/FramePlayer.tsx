'use client';

import React, { useRef, useEffect, useState, useCallback } from 'react';
import { cn } from '@/lib/utils';
import { fetchFrame } from '../api';
import { BasicLoader } from '@/shared/ui/loader';

interface FramePlayerProps {
  runId: string;
  frameNumber: number;
  className?: string;
}

export function FramePlayer({ runId, frameNumber, className }: FramePlayerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const frameCache = useRef<Map<number, HTMLImageElement>>(new Map());
  const [isLoading, setIsLoading] = useState(true);
  const loadFrameRef = useRef<(frameNum: number) => void>(() => {});

  // Load a single frame
  const loadFrame = useCallback(async (frameNum: number) => {
    try {
      const response = await fetchFrame(runId, frameNum);
      const frameUrl = response.url || response;

      const img = new Image();
      img.crossOrigin = 'anonymous';

      img.onload = () => {
        frameCache.current.set(frameNum, img);
        // If this is the current frame, render it immediately
        if (frameNum === frameNumber) {
          const canvas = canvasRef.current;
          if (canvas) {
            const ctx = canvas.getContext('2d');
            if (ctx && img.complete) {
              if (canvas.width !== img.width || canvas.height !== img.height) {
                canvas.width = img.width;
                canvas.height = img.height;
              }
              ctx.clearRect(0, 0, canvas.width, canvas.height);
              ctx.drawImage(img, 0, 0);
              setIsLoading(false);
            }
          }
        }
      };

      img.onerror = () => {
        console.error(`Failed to load frame ${frameNum}`);
        setIsLoading(false);
      };

      img.src = frameUrl;
    } catch (error) {
      console.error(`Error fetching frame ${frameNum}:`, error);
      setIsLoading(false);
    }
  }, [runId, frameNumber]);

  // Render the current frame
  const renderFrame = useCallback((frameNum: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const img = frameCache.current.get(frameNum);
    if (img && img.complete) {
      // Set canvas size to match image
      if (canvas.width !== img.width || canvas.height !== img.height) {
        canvas.width = img.width;
        canvas.height = img.height;
      }

      // Clear and draw new frame
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0);
      setIsLoading(false);
    } else {
      setIsLoading(true);
      // Try to load the frame if not in cache
      loadFrameRef.current?.(frameNum);
    }
  }, []);

  // Store loadFrame in ref to avoid circular dependency
  useEffect(() => {
    loadFrameRef.current = loadFrame;
  }, [loadFrame]);

  // Preload frames for smooth playback
  useEffect(() => {
    const preloadRange = 30; // Preload ±30 frames
    const framesToPreload: number[] = [];

    // Add frames to preload list
    for (let i = Math.max(0, frameNumber - preloadRange);
         i < frameNumber + preloadRange;
         i++) {
      framesToPreload.push(i);
    }

    // Preload frames that aren't already cached
    framesToPreload.forEach(async (frameNum) => {
      if (!frameCache.current.has(frameNum)) {
        try {
          // Get the frame URL from the API
          const response = await fetchFrame(runId, frameNum);
          const frameUrl = response.url || response;

          const img = new Image();
          img.crossOrigin = 'anonymous';

          img.onload = () => {
            frameCache.current.set(frameNum, img);
            // If this is the current frame, render it immediately
            if (frameNum === frameNumber) {
              renderFrame(frameNumber);
            }
          };

          img.onerror = () => {
            console.error(`Failed to load frame ${frameNum}`);
          };

          img.src = frameUrl;
        } catch (error) {
          console.error(`Error fetching frame ${frameNum}:`, error);
        }
      }
    });

    // Clean up old frames to prevent memory leaks
    const maxCacheSize = 100;
    if (frameCache.current.size > maxCacheSize) {
      const sortedFrames = Array.from(frameCache.current.keys()).sort((a, b) => a - b);
      const framesToRemove = sortedFrames.slice(0, sortedFrames.length - maxCacheSize);
      framesToRemove.forEach(frame => frameCache.current.delete(frame));
    }
  }, [frameNumber, runId, renderFrame]);

  // Render frame when frameNumber changes
  useEffect(() => {
    renderFrame(frameNumber);
  }, [frameNumber, renderFrame]);

  return (
    <div className={cn("relative", className)}>
      <canvas
        ref={canvasRef}
        className="w-full h-full"
        style={{
          imageRendering: 'crisp-edges',
          objectFit: 'contain'
        }}
      />
      {isLoading && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/50">
          <div className="text-white text-center">
            <BasicLoader size={32} className="mx-auto" />
            <p className="mt-2 text-sm">Loading frame {frameNumber}...</p>
          </div>
        </div>
      )}
    </div>
  );
}
