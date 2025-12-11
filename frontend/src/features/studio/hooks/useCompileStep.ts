import { useMutation, useQueryClient } from '@tanstack/react-query';
import { http as api } from '@/shared/api/client';
import { toast } from 'sonner';
import type { StepDraft } from '@/generated';

interface CompileStepParams {
  testId: number;
  stepId: string;
  substeps: Array<{
    verb: string;
    args: Record<string, any>;
    reasoning?: string;
  }>;
  stepData?: Record<string, any>;
}

interface CompileStepResponse {
  success: boolean;
  compiledStep: StepDraft;
  message?: string;
}

export function useCompileStep() {
  const queryClient = useQueryClient();

  const mutation = useMutation<CompileStepResponse, Error, CompileStepParams>({
    mutationFn: async ({ testId, stepId, substeps, stepData }) => {
      // Use draft endpoint if testId is 0 or not provided (draft mode)
      const endpoint = testId > 0
        ? `/api/v1/tests/${testId}/steps/${stepId}/compile`
        : `/api/v1/tests/draft/steps/${stepId}/compile`;

      const response = await api.post<CompileStepResponse>(
        endpoint,
        { substeps, step_data: stepData }
      );

      if (!response.data.success) {
        throw new Error(response.data.message || 'Failed to compile step');
      }

      return response.data;
    },
    onSuccess: (data, variables) => {
      // Invalidate test query to refetch the updated step
      queryClient.invalidateQueries({ queryKey: ['test', variables.testId] });

      // Show success message
      toast.success('Step compiled successfully', {
        description: 'Substeps have been locked and will run deterministically',
        duration: 3000,
      });
    },
    onError: (error: Error) => {
      toast.error('Failed to compile step', {
        description: error.message || 'Please try again',
        duration: 5000,
      });
    },
  });

  return {
    compileStep: mutation.mutate,
    compileStepAsync: mutation.mutateAsync,
    isCompiling: mutation.isPending,
    isSuccess: mutation.isSuccess,
    error: mutation.error,
  };
}
