import { useQuery } from '@tanstack/react-query';
import { http } from '@/shared/api/client';

interface AISubstep {
  id: string;
  type: string;
  content: string;
  status: string;
  timestamp: number;
  metadata?: any;
}

interface SubstepsResponse {
  substeps: AISubstep[];
}

/**
 * Fetch saved AI_NL substeps for a specific step
 */
export function useAISubsteps(runId: string | undefined, stepId: string | undefined) {
  return useQuery<SubstepsResponse>({
    queryKey: ['ai-substeps', runId, stepId],
    queryFn: async () => {
      if (!runId || !stepId) {
        return { substeps: [] };
      }

      try {
        const response = await http.get<SubstepsResponse>(`/api/v1/runs/${runId}/steps/${stepId}/substeps`);
        return response.data;
      } catch (error: any) {
        if (error.response?.status === 404) {
          // Step not found, return empty substeps
          return { substeps: [] };
        }
        throw error;
      }
    },
    enabled: !!runId && !!stepId,
    staleTime: 5 * 60 * 1000, // Consider data stale after 5 minutes
  });
}

/**
 * Fetch all AI_NL substeps for a run
 */
export function useAllAISubsteps(runId: string | undefined, stepIds: string[]) {
  return useQuery<Record<string, AISubstep[]>>({
    queryKey: ['all-ai-substeps', runId, stepIds],
    queryFn: async () => {
      if (!runId || stepIds.length === 0) {
        return {};
      }

      // Fetch substeps for all AI_NL steps in parallel
      const promises = stepIds.map(async (stepId) => {
        try {
          const response = await http.get<SubstepsResponse>(`/api/v1/runs/${runId}/steps/${stepId}/substeps`);
          return { stepId, substeps: response.data.substeps };
        } catch (error: any) {
          if (error.response?.status === 404) {
            return { stepId, substeps: [] };
          }
          console.error(`Failed to fetch substeps for step ${stepId}:`, error);
          return { stepId, substeps: [] };
        }
      });

      const results = await Promise.all(promises);

      // Convert array to object keyed by stepId
      return results.reduce((acc, { stepId, substeps }) => {
        acc[stepId] = substeps;
        return acc;
      }, {} as Record<string, AISubstep[]>);
    },
    enabled: !!runId && stepIds.length > 0,
    staleTime: 5 * 60 * 1000, // Consider data stale after 5 minutes
  });
}
