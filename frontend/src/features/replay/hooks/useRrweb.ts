import { useQuery } from '@tanstack/react-query';
import { fetchRrwebEvents, fetchReplayTimeline, fetchReplayManifest } from '../api';

/**
 * Hook to fetch rrweb recording events for a test run
 */
export const useRrwebEvents = (runId: string) => {
  return useQuery({
    queryKey: ['rrweb', runId],
    queryFn: () => fetchRrwebEvents(runId),
    enabled: !!runId,
    staleTime: Infinity, // rrweb data doesn't change
    gcTime: 1000 * 60 * 5, // Cache for 5 minutes
  });
};

/**
 * Hook to fetch timeline data including rrweb step markers
 */
export const useRrwebTimeline = (runId: string) => {
  return useQuery({
    queryKey: ['timeline', runId],
    queryFn: () => fetchReplayTimeline(runId),
    enabled: !!runId,
  });
};

/**
 * Hook to fetch replay manifest
 */
export const useReplayManifest = (runId: string) => {
  return useQuery({
    queryKey: ['manifest', runId],
    queryFn: () => fetchReplayManifest(runId),
    enabled: !!runId,
  });
};
