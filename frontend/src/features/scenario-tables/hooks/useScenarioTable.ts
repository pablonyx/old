import { useQuery } from '@tanstack/react-query';
import * as api from '../api';

/* ------ details page ---- */
export function useScenarioTable(scenarioTableId: number) {
  return useQuery({
    queryKey: ['scenarioTable', scenarioTableId],
    queryFn: () => api.fetchScenarioTable(scenarioTableId),
    enabled: !!scenarioTableId,
  });
}
