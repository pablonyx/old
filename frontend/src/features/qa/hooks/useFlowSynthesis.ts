import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import * as api from '../api';

interface FlowSynthesisResult {
  status: 'completed' | 'in_progress';
  message?: string;
  flow_count: number;
  flows: Array<{
    id: string;
    title: string;
    description: string;
    confidence_score: number;
  }>;
}

export function useFlowSynthesis() {
  const queryClient = useQueryClient();

  return useMutation<FlowSynthesisResult, Error, string>({
    mutationFn: (scoutRunId: string) => api.synthesizeFlows(scoutRunId),
    onSuccess: (data) => {
      if (data.status === 'completed') {
        toast.success(`Successfully synthesized ${data.flow_count} flows!`);
      } else {
        toast.info('Flow generation started. This may take a few minutes.');
      }

      // Invalidate both scout runs and user flows
      queryClient.invalidateQueries({ queryKey: ['scoutRuns'] });
      queryClient.invalidateQueries({ queryKey: ['userFlows'] });

      // If in progress, set up polling
      if (data.status === 'in_progress') {
        // Poll for flows every 5 seconds
        const pollInterval = setInterval(() => {
          queryClient.invalidateQueries({ queryKey: ['userFlows'] });
        }, 5000);

        // Stop polling after 2 minutes
        setTimeout(() => clearInterval(pollInterval), 120000);
      }
    },
    onError: (error: Error) => {
      toast.error(`Flow synthesis failed: ${error.message}`);
    },
  });
}
