import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import * as api from '../api';
import type { ScoutRunCreate } from '../api';
import { generateMockScoutRuns, isMockDataEnabled } from '../utils/mockData';

export function useScoutRuns() {
  return useQuery({
    queryKey: ['scoutRuns'],
    queryFn: async () => {
      if (isMockDataEnabled()) {
        return generateMockScoutRuns(15);
      }
      return api.fetchScoutRuns();
    },
    refetchInterval: 5000, // Refetch every 5 seconds
  });
}

export function useScoutRun(scoutRunId: string | undefined) {
  return useQuery({
    queryKey: ['scoutRuns', scoutRunId],
    queryFn: () => scoutRunId ? api.getScoutRun(scoutRunId) : Promise.reject(),
    enabled: !!scoutRunId,
  });
}

export function useCreateScoutRun() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (data: ScoutRunCreate) => api.createScoutRun(data),
    onSuccess: () => {
      toast.success('Scout run started successfully');
      queryClient.invalidateQueries({ queryKey: ['scoutRuns'] });
    },
    onError: (error: Error) => {
      toast.error(`Failed to start scout run: ${error.message}`);
    },
  });
}
