import { useQuery } from '@tanstack/react-query';
import { fetchReplayManifest } from '../api';

export const useReplayData = (runId: string) => {
  return useQuery({
    queryKey: ['replay-data', runId],
    queryFn: () => fetchReplayManifest(runId),
    staleTime: 5 * 60 * 1000, // 5 minutes
    enabled: !!runId,
  });
};
