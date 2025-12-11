import { useQuery } from '@tanstack/react-query';
import * as api from '../api';
import { getDemoFlows, getDemoFlow } from '../demo/demoApi';
import { DEMO_MODE, DEMO_PREFILLED_MODE } from '@/lib/constants';

export function useUserFlows() {
  return useQuery({
    queryKey: ['userFlows'],
    queryFn: async () => {
      if (DEMO_MODE || DEMO_PREFILLED_MODE) {
        const flows = await getDemoFlows();
        if (flows) return flows;
      }
      return api.fetchUserFlows();
    },
    refetchInterval: 2000, // Poll every 2 seconds to see new flows
  });
}

export function useUserFlow(flowId: string | undefined) {
  return useQuery({
    queryKey: ['userFlows', flowId],
    queryFn: async () => {
      if (!flowId) return Promise.reject();

      if (DEMO_MODE || DEMO_PREFILLED_MODE) {
        const flow = await getDemoFlow(flowId);
        if (flow) return flow;
      }

      return api.getUserFlow(flowId);
    },
    enabled: !!flowId,
  });
}
