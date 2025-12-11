import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';

export { useDefaultSuiteId } from './useDefaultSuite';
import { toast } from 'sonner';
import * as api from '../api';
import { useSessionCtx } from '@/shared/context';
import type {
  SuiteCreate,
  SuiteUpdate,
  RunRequestPayload,
  BackendAppFeaturesSuitesSchemasScheduleCreate,
  RunStatus,
} from '@/generated';

// Hook for fetching suites list
export const useSuites = (options: {
  skip?: number;
  limit?: number;
  tag?: string | null;
  search?: string | null;
  enabled?: boolean;
} = {}) => {
  const { skip, limit, tag, search, enabled = true } = options;
  const { currentOrg } = useSessionCtx();

  return useQuery({
    queryKey: ['suites', currentOrg?.id, { skip, limit, tag, search }],
    queryFn: () => api.fetchSuites({ skip, limit, tag, search }),
    enabled: enabled && !!currentOrg,
  });
};

// Hook for fetching a single suite
export const useSuite = (suiteId: number, enabled = true) => {
  const { currentOrg } = useSessionCtx();

  return useQuery({
    queryKey: ['suite', currentOrg?.id, suiteId],
    queryFn: () => api.fetchSuite(suiteId),
    enabled: !!suiteId && enabled && !!currentOrg,
  });
};

// Hook for creating a suite
export const useCreateSuite = () => {
  const queryClient = useQueryClient();
  const { currentOrg } = useSessionCtx();

  return useMutation({
    mutationFn: (data: SuiteCreate) => api.createSuite(data),
    onSuccess: () => {
      toast.success('Suite created successfully');
      queryClient.invalidateQueries({ queryKey: ['suites', currentOrg?.id] });
    },
    onError: (error: any) => {
      toast.error(`Failed to create suite: ${error.message}`);
    },
  });
};

// Hook for updating a suite
export const useUpdateSuite = (suiteId: number) => {
  const queryClient = useQueryClient();
  const { currentOrg } = useSessionCtx();

  return useMutation({
    mutationFn: (data: SuiteUpdate) => api.updateSuite(suiteId, data),
    onSuccess: () => {
      toast.success('Suite updated successfully');
      queryClient.invalidateQueries({ queryKey: ['suites', currentOrg?.id] });
      queryClient.invalidateQueries({ queryKey: ['suite', currentOrg?.id, suiteId] });
    },
    onError: (error: any) => {
      toast.error(`Failed to update suite: ${error.message}`);
    },
  });
};

// Hook for deleting a suite
export const useDeleteSuite = () => {
  const queryClient = useQueryClient();
  const { currentOrg } = useSessionCtx();

  return useMutation({
    mutationFn: (suiteId: number) => api.deleteSuite(suiteId),
    onSuccess: () => {
      toast.success('Suite deleted successfully');
      queryClient.invalidateQueries({ queryKey: ['suites', currentOrg?.id] });
    },
    onError: (error: any) => {
      toast.error(`Failed to delete suite: ${error.message}`);
    },
  });
};

// Hook for deleting multiple suites
export const useDeleteMultipleSuites = () => {
  const queryClient = useQueryClient();
  const { currentOrg } = useSessionCtx();

  return useMutation({
    mutationFn: (suiteIds: Array<number>) => api.deleteMultipleSuites(suiteIds),
    onSuccess: () => {
      toast.success('Suites deleted successfully');
      queryClient.invalidateQueries({ queryKey: ['suites', currentOrg?.id] });
    },
    onError: (error: any) => {
      toast.error(`Failed to delete suites: ${error.message}`);
    },
  });
};

// Hook for adding tests to a suite
export const useAddTestsToSuite = (suiteId: number) => {
  const queryClient = useQueryClient();
  const { currentOrg } = useSessionCtx();

  return useMutation({
    mutationFn: (testIds: Array<number>) => api.addTestsToSuite(suiteId, testIds),
    onSuccess: () => {
      toast.success('Tests added to suite successfully');
      queryClient.invalidateQueries({ queryKey: ['suite', currentOrg?.id, suiteId] });
    },
    onError: (error: any) => {
      toast.error(`Failed to add tests to suite: ${error.message}`);
    },
  });
};

// Hook for removing a test from a suite
export const useRemoveTestFromSuite = (suiteId: number) => {
  const queryClient = useQueryClient();
  const { currentOrg } = useSessionCtx();

  return useMutation({
    mutationFn: (testId: number) => api.removeTestFromSuite(suiteId, testId),
    onSuccess: () => {
      toast.success('Test removed from suite successfully');
      queryClient.invalidateQueries({ queryKey: ['suite', currentOrg?.id, suiteId] });
      // Also invalidate the tests query to refresh the test list
      queryClient.invalidateQueries({ queryKey: ['tests', currentOrg?.id, { suite_id: suiteId }] });
    },
    onError: (error: any) => {
      toast.error(`Failed to remove test from suite: ${error.message}`);
    },
  });
};

// Hook for creating or updating a schedule
export const useScheduleSuite = (suiteId: number) => {
  const queryClient = useQueryClient();
  const { currentOrg } = useSessionCtx();

  return useMutation({
    mutationFn: (data: BackendAppFeaturesSuitesSchemasScheduleCreate) => api.createOrUpdateSchedule(suiteId, data),
    onSuccess: () => {
      toast.success('Suite schedule updated successfully');
      queryClient.invalidateQueries({ queryKey: ['suite', currentOrg?.id, suiteId] });
    },
    onError: (error: any) => {
      toast.error(`Failed to update suite schedule: ${error.message}`);
    },
  });
};

// Hook for deleting a schedule
export const useDeleteSchedule = (suiteId: number) => {
  const queryClient = useQueryClient();
  const { currentOrg } = useSessionCtx();

  return useMutation({
    mutationFn: () => api.deleteSchedule(suiteId),
    onSuccess: () => {
      toast.success('Suite schedule removed successfully');
      queryClient.invalidateQueries({ queryKey: ['suite', currentOrg?.id, suiteId] });
    },
    onError: (error: any) => {
      toast.error(`Failed to remove suite schedule: ${error.message}`);
    },
  });
};

// Hook for running a suite
export const useRunSuite = () => {
  return useMutation({
    mutationFn: ({ suiteId, runOptions }: { suiteId: number; runOptions: RunRequestPayload }) =>
      api.runSuite(suiteId, runOptions),
    onSuccess: () => {
      toast.success('Suite run queued successfully');
    },
    onError: (error: any) => {
      toast.error(`Failed to queue suite run: ${error.message}`);
    },
  });
};

// Hook for fetching suite runs
export const useSuiteRuns = (
  suiteId: number,
  options: {
    limit?: number;
    offset?: number;
    runStatus?: RunStatus | null;
    enabled?: boolean;
  } = {}
) => {
  const { limit, offset, runStatus, enabled = true } = options;
  const { currentOrg } = useSessionCtx();

  return useQuery({
    queryKey: ['suiteRuns', currentOrg?.id, suiteId, { limit, offset, runStatus }],
    queryFn: () => api.fetchSuiteRuns(suiteId, { limit, offset, runStatus }),
    enabled: !!suiteId && enabled && !!currentOrg,
  });
};

// Hook for fetching a specific suite run
export const useSuiteRun = (suiteId: number, suiteRunId: string, enabled = true) => {
  const { currentOrg } = useSessionCtx();

  return useQuery({
    queryKey: ['suiteRun', currentOrg?.id, suiteId, suiteRunId],
    queryFn: () => api.fetchSuiteRun(suiteId, suiteRunId),
    enabled: !!suiteId && !!suiteRunId && enabled && !!currentOrg,
  });
};

// Hook for fetching test runs for a suite run
export const useSuiteRunTestRuns = (suiteId: number, suiteRunId: string, enabled = true) => {
  const { currentOrg } = useSessionCtx();

  return useQuery({
    queryKey: ['suiteRunTestRuns', currentOrg?.id, suiteId, suiteRunId],
    queryFn: () => api.fetchSuiteRunTestRuns(suiteId, suiteRunId),
    enabled: !!suiteId && !!suiteRunId && enabled && !!currentOrg,
  });
};
