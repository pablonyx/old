import { useQuery } from '@tanstack/react-query';
import { DEMO_MODE, DEMO_PREFILLED_MODE } from '@/lib/constants';
import { generateDemoVideoBugs } from '../demo/demoBugData';
import { BugSummary } from '../types/video-bugs';

export function useVideoBugs() {
  return useQuery<BugSummary[]>({
    queryKey: ['videoBugs'],
    queryFn: async () => {
      if (DEMO_MODE || DEMO_PREFILLED_MODE) {
        // Return demo video bugs in demo mode or prefilled mode
        return generateDemoVideoBugs();
      }

      // TODO: Implement real API endpoint for video bugs
      // For now, return empty array
      return [];
    },
    refetchInterval: 30000, // Refetch every 30 seconds
  });
}
