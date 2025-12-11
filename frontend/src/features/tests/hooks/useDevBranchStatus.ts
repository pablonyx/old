import { useQuery } from '@tanstack/react-query';
import { TestsApi } from '@/generated';
import { makeClient } from '@/shared/api/client';

export function useDevBranchStatus() {
  const testsApi = makeClient(TestsApi);

  return useQuery({
    queryKey: ['devBranchStatus'],
    queryFn: async () => {
      return await testsApi.getDevBranchStatusApiV1TestsDevBranchStatusGet({});
    },
    staleTime: 30 * 1000, // Cache for 30 seconds
    refetchInterval: 60 * 1000, // Refetch every minute
  });
}
