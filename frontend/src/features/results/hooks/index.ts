import { useQuery } from '@tanstack/react-query';
import {
  fetchRun,
  fetchRuns,
  fetchSuiteRun,
  fetchSuiteRuns,
  fetchRunsForSuiteRun,
  fetchAllSuiteRuns,
  fetchRunDetail,
  fetchSuiteRunDetail
} from '../api';
import { queryKeys } from './queryKeys';
import { ResultsListParams } from '../models';

type QueryOpts = { enabled?: boolean; refetchInterval?: number };

/**
 * Hook for fetching a single run by ID
 */
export const useRun = (runId: string, options: QueryOpts = { enabled: true }) => {
  return useQuery({
    queryKey: ['run', runId],
    queryFn: () => fetchRun(runId),
    enabled: !!runId && (options.enabled ?? true),
    refetchInterval: options.refetchInterval,
  });
};

/**
 * Hook for fetching a list of runs with optional filtering
 */
export const useRuns = (params: ResultsListParams = {}) => {
  return useQuery({
    queryKey: queryKeys.runs(params),
    queryFn: () => fetchRuns(params),
  });
};

/**
 * Hook for fetching test runs for a specific test
 * Pass `{ refetchInterval: 5000 }` to poll every 5 s.
 */
export const useTestRuns = (
  testId: string,
  params: { skip?: number; limit?: number } = {},
  options: QueryOpts = { enabled: true }
) => {
  return useQuery({
    queryKey: ['testRuns', testId, params],
    queryFn: () => fetchRuns({ ...params, testId }),
    enabled: !!testId && (options.enabled ?? true),
    refetchInterval: options.refetchInterval,
  });
};


/**
 * Hook for fetching test runs for a specific test
 */
export const useTestRunsBySlug = (
  slug: string,
  params: { skip?: number; limit?: number } = {},
  options: QueryOpts = { enabled: true }
) => {
  return useQuery({
    queryKey: ['testRuns', slug, params],
    queryFn: () => fetchRuns({ ...params, slug }),
    enabled: !!slug && (options.enabled ?? true),
    refetchInterval: options.refetchInterval,
  });
};

/**
 * Hook for fetching a single suite run by ID
 */
export const useSuiteRun = (suiteId: number, suiteRunId: string, options: QueryOpts = { enabled: true }) => {
  return useQuery({
    queryKey: ['suiteRun', suiteRunId],
    queryFn: () => fetchSuiteRun(suiteId, suiteRunId),
    enabled: !!suiteRunId && (options.enabled ?? true),
    refetchInterval: options.refetchInterval,
  });
};

/**
 * Hook for fetching suite runs
 */
export const useSuiteRuns = (
  suiteId: number,
  params: ResultsListParams = {},
  options: QueryOpts = {}
) => {
  return useQuery({
    queryKey: ['suiteRuns', suiteId, params],
    queryFn: () => fetchSuiteRuns(suiteId, params),
    refetchInterval: options.refetchInterval,
  });
};

/**
 * Hook for fetching runs for a specific suite run
 */
export const useSuiteRunTests = (
  suiteId: number,
  suiteRunId: string,
  options: QueryOpts = { enabled: true }
) => {
  return useQuery({
    queryKey: ['suiteRunTests', suiteRunId],
    queryFn: () => fetchRunsForSuiteRun(suiteId, suiteRunId),
    enabled: !!suiteRunId && (options.enabled ?? true),
    refetchInterval: options.refetchInterval,
  });
};

/**
 * Hook for polling run data with fixed interval
 */
export const usePollRun = (runId: string, interval = 5000) => {
  return useQuery({
    queryKey: ['polledRun', runId],
    queryFn: () => fetchRun(runId),
    enabled: !!runId,
    refetchInterval: interval,
  });
};

export { useAllRuns, useSuiteRunChildRuns, useAllSuiteRunsList, useStandaloneTestRuns } from './useAllRuns';

export const useAllSuiteRuns = (params: {
  skip?: number;
  limit?: number;
  status?: string;
  trigger?: string;
} = {}) => {
  return useQuery({
    queryKey: queryKeys.allSuiteRuns(params),
    queryFn: () => fetchAllSuiteRuns(params),
  });
};

/**
 * Hook for fetching details of a specific run
 */
export const useRunDetail = (runId: string) => {
  return useQuery({
    queryKey: queryKeys.runDetail(runId),
    queryFn: () => fetchRunDetail(runId),
    enabled: !!runId
  });
};

/**
 * Hook for fetching details of a specific suite run
 */
export const useSuiteRunDetail = (suiteId: number, suiteRunId: string) => {
  return useQuery({
    queryKey: queryKeys.suiteRunDetail(suiteId, suiteRunId),
    queryFn: () => fetchSuiteRunDetail(suiteId, suiteRunId),
    enabled: !!suiteId && !!suiteRunId
  });
};

/**
 * Hook for fetching test runs within a suite run
 */
export const useRunsForSuiteRun = (suiteId: number, suiteRunId: string) => {
  return useQuery({
    queryKey: queryKeys.runsForSuiteRun(suiteId, suiteRunId),
    queryFn: () => fetchRunsForSuiteRun(suiteId, suiteRunId),
    enabled: !!suiteId && !!suiteRunId
  });
};
