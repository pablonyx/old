import { useQuery } from '@tanstack/react-query';
import * as api from '../api';

export function useFlowSuccessMatrix(swarmJobId: string) {
  return useQuery({
    queryKey: ['flowSuccessMatrix', swarmJobId],
    queryFn: () => api.getFlowSuccessMatrix(swarmJobId),
    enabled: !!swarmJobId,
  });
}
