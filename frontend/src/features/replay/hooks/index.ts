import { useQuery } from '@tanstack/react-query';
import { fetchFrameManifest, fetchReplayTimeline } from '../api';

export const useFrameManifest = (runId: string) => {
  return useQuery({
    queryKey: ['frame-manifest', runId],
    queryFn: () => fetchFrameManifest(runId),
    staleTime: 10 * 60 * 1000, // 10 minutes
    enabled: !!runId,
  });
};

export const useReplayTimeline = (runId: string) => {
  return useQuery({
    queryKey: ['replay-timeline', runId],
    queryFn: () => fetchReplayTimeline(runId),
    staleTime: 10 * 60 * 1000, // 10 minutes
    enabled: !!runId,
  });
};

export { useFrameLoader } from './useFrameLoader';
export { useRrwebEvents, useReplayManifest, useRrwebTimeline } from './useRrweb';
