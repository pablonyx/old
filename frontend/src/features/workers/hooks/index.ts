import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import * as api from '../api';

// Query hook for fetching steps metadata
export const useStepsMetadata = () =>
  useQuery({
    queryKey: ['steps-metadata'],
    queryFn: api.fetchStepsMetadata,
  });

// Mutation hook for starting a worker
export const useStartWorker = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: api.startWorker,
    onSuccess: () => {
      toast.success('Worker started successfully');
      queryClient.invalidateQueries({ queryKey: ['worker'] });
    },
    onError: (error: Error) => {
      toast.error(`Failed to start worker: ${error.message}`);
    },
  });
};

// Mutation hook for restarting a worker
export const useRestartWorker = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: api.restartWorker,
    onSuccess: () => {
      toast.success('Worker restarted successfully');
      queryClient.invalidateQueries({ queryKey: ['worker'] });
    },
    onError: (error: Error) => {
      toast.error(`Failed to restart worker: ${error.message}`);
    },
  });
};

// Mutation hook for stopping a worker
export const useStopWorker = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: api.stopWorker,
    onSuccess: () => {
      toast.success('Worker stopped successfully');
      queryClient.invalidateQueries({ queryKey: ['worker'] });
    },
    onError: (error: Error) => {
      toast.error(`Failed to stop worker: ${error.message}`);
    },
  });
};
