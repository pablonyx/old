import { useQuery } from '@tanstack/react-query';
import * as api from '../api';
import { getDemoSwarmJobs } from '../demo/demoApi';
import { DEMO_MODE } from '@/lib/constants';
import { generateMockSwarmJobs, isMockDataEnabled } from '../utils/mockData';

export function useSwarmJobs() {
  return useQuery({
    queryKey: ['swarmJobs'],
    queryFn: async () => {
      if (isMockDataEnabled()) {
        return generateMockSwarmJobs(12);
      }
      if (DEMO_MODE) {
        const jobs = await getDemoSwarmJobs();
        if (jobs) return jobs;
      }
      return api.fetchSwarmJobs();
    },
    refetchInterval: 10000, // Refetch every 10 seconds
  });
}

export function useSwarmJob(swarmJobId: string | undefined) {
  return useQuery({
    queryKey: ['swarmJobs', swarmJobId],
    queryFn: () => swarmJobId ? api.getSwarmJob(swarmJobId) : Promise.reject(),
    enabled: !!swarmJobId,
  });
}
