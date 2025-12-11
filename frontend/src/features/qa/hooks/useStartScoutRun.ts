import { useMutation, useQueryClient } from '@tanstack/react-query';
import { http } from '@/shared/api/client';

interface StartScoutRunParams {
  entry_url: string;
  max_pages: number;
  max_time_minutes: number;
  crawl_strategy: string;
}

export function useStartScoutRun({ onSuccess, onError }: {
  onSuccess?: () => void;
  onError?: (error: any) => void;
}) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (params: StartScoutRunParams) => {
      const response = await http.post('/api/v1/user-qa/scout', params);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['scoutRuns'] });
      onSuccess?.();
    },
    onError,
  });
}
