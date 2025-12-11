import { useQuery } from '@tanstack/react-query';
import { http } from '@/shared/api/client';
import { DEMO_MODE, DEMO_PREFILLED_MODE } from '@/lib/constants';
import { generateDemoBugReports } from '../demo/demoBugData';
import { BugReportRead } from '@/generated';
import { generateMockBugs, isMockDataEnabled } from '../utils/mockData';

export type BugReport = BugReportRead;

export function useBugReports() {
  return useQuery<BugReport[]>({
    queryKey: ['bugReports'],
    queryFn: async () => {
      // Check if mock data is enabled
      if (isMockDataEnabled()) {
        const list = generateMockBugs(10);
        const deduped = list.filter((bug, index, self) =>
          index === self.findIndex((b) => b.description === bug.description)
        );
        return deduped;
      }

      if (DEMO_MODE || DEMO_PREFILLED_MODE) {
        // Return demo bugs in demo mode or prefilled mode
        return generateDemoBugReports();
      }

      // TODO: Need to implement a general bugs endpoint or use swarm-specific one
      const response = await http.get('/api/v1/swarms/recent/bugs');
      return response.data;
    },
    refetchInterval: 30000, // Refetch every 30 seconds
  });
}
