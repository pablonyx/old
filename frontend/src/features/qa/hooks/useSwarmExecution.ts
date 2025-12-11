import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import * as api from '../api';
import type { SwarmExecuteRequest } from '../api';

interface SwarmExecutionData extends SwarmExecuteRequest {
  suiteId: number;
}

export function useSwarmExecution() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ suiteId, ...data }: SwarmExecutionData) => api.executeSwarm(suiteId, data),
    onSuccess: (data) => {
      toast.success('Swarm execution started!');
      queryClient.invalidateQueries({ queryKey: ['swarmJobs'] });
      return data;
    },
    onError: (error: Error) => {
      toast.error(`Failed to start swarm: ${error.message}`);
    },
  });
}
