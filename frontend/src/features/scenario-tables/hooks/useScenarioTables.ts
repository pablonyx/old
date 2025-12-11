import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import * as api from '../api';
import type { ScenarioTableCreate, ScenarioTableUpdate } from '@/generated';

/* ------ list page ------ */
export const useScenarioTables = () =>
  useQuery({
    queryKey: ['scenarioTables'],
    queryFn: () => api.fetchScenarioTables()
  });

/* ------ create ------ */
export const useCreateScenarioTable = () => {
  const qc = useQueryClient();

  return useMutation({
    mutationFn: (body: ScenarioTableCreate) => api.createScenarioTable(body),
    onSuccess: () => {
      toast.success('Scenario table created');
      qc.invalidateQueries({ queryKey: ['scenarioTables'] });
    },
    onError: (e: Error) => {
      toast.error(e.message);
    },
  });
};

/* ------ update ------ */
export const useUpdateScenarioTable = () => {
  const qc = useQueryClient();

  return useMutation({
    mutationFn: ({ scenarioTableId, body }: { scenarioTableId: number; body: ScenarioTableUpdate }) =>
      api.updateScenarioTable(scenarioTableId, body),
    onSuccess: () => {
      toast.success('Scenario table updated');
      qc.invalidateQueries({ queryKey: ['scenarioTables'] });
      qc.invalidateQueries({ queryKey: ['scenarioTable'] });
    },
    onError: (e: Error) => {
      toast.error(e.message);
    },
  });
};

/* ------ delete ------ */
export const useDeleteScenarioTable = () => {
  const qc = useQueryClient();

  return useMutation({
    mutationFn: (scenarioTableId: number) => api.deleteScenarioTable(scenarioTableId),
    onSuccess: () => {
      toast.success('Scenario table deleted');
      qc.invalidateQueries({ queryKey: ['scenarioTables'] });
    },
    onError: (e: Error) => {
      toast.error(e.message);
    },
  });
};
