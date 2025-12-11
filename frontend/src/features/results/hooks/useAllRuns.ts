import { useQuery } from '@tanstack/react-query';
import { makeClient } from '@/shared/api/client';
import { RunsApi, SuitesApi, RunRead, SuiteRunWithDetails, RunListItem } from '@/generated';

const runsApi = makeClient(RunsApi);
const suitesApi = makeClient(SuitesApi);

interface UseAllRunsParams {
  type?: 'all' | 'test' | 'suite';
  status?: string;
  trigger?: string;
  limit?: number;
}

type RunWithType = (RunRead & { type: 'test' }) | (SuiteRunWithDetails & { type: 'suite' });

export const useAllRuns = (params: UseAllRunsParams) => {
  return useQuery({
    queryKey: ['all-runs', params],
    queryFn: async (): Promise<RunWithType[]> => {
      const { type = 'all', status, trigger, limit = 50 } = params;

      // Build query params
      const queryParams = {
        limit,
        ...(status && { status }),
        ...(trigger && { trigger })
      };

      if (type === 'all') {
        // Fetch both test runs and suite runs in parallel
        const [testRuns, suiteRuns] = await Promise.all([
          runsApi.listRunsApiV1RunsGet(queryParams),
          runsApi.listSuiteRunsApiV1RunsSuiteRunsGet(queryParams)
        ]);

        // Combine and sort by start time
        const allRuns: RunWithType[] = [
          ...testRuns.map(run => ({ ...run, type: 'test' as const })),
          ...suiteRuns.map(run => ({ ...run, type: 'suite' as const }))
        ].sort((a, b) => {
          const aTime = a.started_at ? new Date(a.started_at).getTime() : 0;
          const bTime = b.started_at ? new Date(b.started_at).getTime() : 0;
          return bTime - aTime;
        });

        return allRuns;
      } else if (type === 'test') {
        const runs = await runsApi.listRunsApiV1RunsGet(queryParams);
        return runs.map(run => ({ ...run, type: 'test' as const }));
      } else {
        const runs = await runsApi.listSuiteRunsApiV1RunsSuiteRunsGet(queryParams);
        return runs.map(run => ({ ...run, type: 'suite' as const }));
      }
    },
    refetchInterval: 5000,
  });
};

// New hook for fetching child runs of a suite run
export const useSuiteRunChildRuns = (suiteId: number | null, suiteRunId: string | null) => {
  return useQuery({
    queryKey: ['suite-run-child-runs', suiteId, suiteRunId],
    queryFn: async (): Promise<RunListItem[]> => {
      if (!suiteId || !suiteRunId) {
        return [];
      }

      return await suitesApi.getSuiteRunTestRunsApiV1SuitesSuiteIdRunsSuiteRunIdRunsGet({
        suiteId,
        suiteRunId
      });
    },
    enabled: !!suiteId && !!suiteRunId,
    refetchInterval: 5000,
  });
};

// Hook for fetching only suite runs (for the main hierarchical view)
export const useAllSuiteRunsList = (params: { status?: string; trigger?: string; limit?: number } = {}) => {
  return useQuery({
    queryKey: ['suite-runs', params],
    queryFn: async (): Promise<SuiteRunWithDetails[]> => {
      const { status, trigger, limit = 50 } = params;

      const queryParams = {
        limit,
        ...(status && { status }),
        ...(trigger && { trigger })
      };

      return await runsApi.listSuiteRunsApiV1RunsSuiteRunsGet(queryParams);
    },
    refetchInterval: 5000,
  });
};

// Hook for fetching only standalone test runs (not part of suites)
export const useStandaloneTestRuns = (params: { status?: string; trigger?: string; limit?: number } = {}) => {
  return useQuery({
    queryKey: ['standalone-test-runs', params],
    queryFn: async (): Promise<RunRead[]> => {
      const { status, trigger, limit = 50 } = params;

      const queryParams = {
        limit,
        ...(status && { status }),
        ...(trigger && { trigger })
      };

      const allRuns = await runsApi.listRunsApiV1RunsGet(queryParams);

      // Filter out runs that are part of suites
      return allRuns.filter(run => !run.suite_run_id);
    },
    refetchInterval: 5000,
  });
};
