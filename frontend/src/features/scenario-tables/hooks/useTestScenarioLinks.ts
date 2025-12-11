import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import * as api from '../api';
import type { TestScenarioTableLink } from '@/generated';

/* ------ test links ------ */
export const useTestScenarioLinks = (testId: number) =>
  useQuery({
    queryKey: ['testScenarioLinks', testId],
    queryFn: () => api.fetchTestLinks(testId),
    enabled: !!testId,
  });

export const useLinkScenarioTable = () => {
  const qc = useQueryClient();

  return useMutation({
    mutationFn: ({ testId, body }: { testId: number; body: TestScenarioTableLink }) =>
      api.linkScenarioTableToTest(testId, body),
    onSuccess: (_, variables) => {
      toast.success('Scenario table linked successfully');
      qc.invalidateQueries({ queryKey: ['testScenarioLinks', variables.testId] });
    },
    onError: () => {
      toast.error('Failed to link scenario table');
    },
  });
};

export const useUnlinkScenarioTable = () => {
  const qc = useQueryClient();

  return useMutation({
    mutationFn: ({ testId, scenarioTableId }: { testId: number; scenarioTableId: number }) =>
      api.unlinkScenarioTableFromTest(testId, scenarioTableId),
    onSuccess: (_, variables) => {
      toast.success('Scenario table unlinked successfully');
      qc.invalidateQueries({ queryKey: ['testScenarioLinks', variables.testId] });
    },
    onError: () => {
      toast.error('Failed to unlink scenario table');
    },
  });
};
