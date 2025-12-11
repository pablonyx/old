import { useRef, useCallback } from 'react';
import { fetchFrame } from '../api';

export const useFrameLoader = (runId: string) => {
  const cache = useRef<Map<number, string>>(new Map());

  const loadFrame = useCallback(async (frameNumber: number): Promise<string> => {
    if (cache.current.has(frameNumber)) {
      return cache.current.get(frameNumber)!;
    }

    try {
      // Use the proper API wrapper instead of raw fetch

      const response = await fetchFrame(runId, frameNumber);

      // If it's a redirect response, get the redirected URL
      let finalUrl: string;
      if (typeof response === 'string') {
        finalUrl = response;
      } else {
        // Handle the case where it might be a response object
        finalUrl = (response as any).url || `Failed to load frame ${frameNumber}`;
      }

      cache.current.set(frameNumber, finalUrl);
      return finalUrl;
    } catch (error) {
      console.error(`Error loading frame ${frameNumber}:`, error);
      throw error;
    }
  }, [runId]);

  const preloadRange = useCallback(async (start: number, end: number) => {
    const promises = [];
    for (let i = start; i <= end; i++) {
      if (!cache.current.has(i)) {
        promises.push(loadFrame(i).catch(() => {})); // Ignore errors in preloading
      }
    }
    await Promise.allSettled(promises);
  }, [loadFrame]);

  return { loadFrame, preloadRange };
};
