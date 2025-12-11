import { useQuery } from '@tanstack/react-query';
import { http } from '@/shared/api/http';

interface RunDebugData {
  run: any; // Use the generated type when available
  stepCounts: {
    total: number;
    passed: number;
    failed: number;
    error: number;
  };
  manifest: any; // Use the generated type when available
  hasFrames: boolean;
  hasReplayData: boolean;
}

export function useRunDebugData(runId: string) {
  return useQuery<RunDebugData>({
    queryKey: ['run-debug-data', runId],
    queryFn: async () => {
      const response = await http.get(`/api/v1/runs/${runId}/debug-data`);
      return response.data;
    },
    enabled: !!runId,
    staleTime: 5 * 60 * 1000, // 5 minutes
  });
}
