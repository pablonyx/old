import { useQuery, useMutation, useQueryClient, UseQueryResult } from '@tanstack/react-query';
import { toast } from 'sonner';
import * as api from '../api';
import type { TestCaseCreate, TestVersionCreate, StepDraft, BaseUrlCreate, BaseUrlUpdate, TestCaseUpdate, DevBranchConfig } from '@/generated';
import { fetchLatestTest } from '../api';
import { TestsApi, ScenarioTablesApi } from '@/generated';
import { makeClient } from '@/shared/api/client';
import { useSessionCtx } from '@/shared/context';

/* ------ base urls ------ */
export const useBaseUrls = () =>
  useQuery({ queryKey: ['baseUrls'], queryFn: () => api.fetchBaseUrls() });

export const useCreateBaseUrl = () => {
  const qc = useQueryClient();

  return useMutation({
    mutationFn: (body: BaseUrlCreate) => api.createBaseUrl(body),
    onSuccess: () => {
      toast.success('Base URL created');
      qc.invalidateQueries({ queryKey: ['baseUrls'] });
    },
    onError: (e: Error) => {
      toast.error(e.message);
    },
  });
};

export const useUpdateBaseUrl = () => {
  const qc = useQueryClient();

  return useMutation({
    mutationFn: ({ baseUrlId, body }: { baseUrlId: number; body: BaseUrlUpdate }) =>
      api.updateBaseUrl(baseUrlId, body),
    onSuccess: () => {
      toast.success('Base URL updated');
      qc.invalidateQueries({ queryKey: ['baseUrls'] });
    },
    onError: (e: Error) => {
      toast.error(e.message);
    },
  });
};

export const useDeleteBaseUrl = () => {
  const qc = useQueryClient();

  return useMutation({
    mutationFn: (baseUrlId: number) => api.deleteBaseUrl(baseUrlId),
    onSuccess: () => {
      toast.success('Base URL deleted');
      qc.invalidateQueries({ queryKey: ['baseUrls'] });
    },
    onError: (e: Error) => {
      toast.error(e.message);
    },
  });
};

/* ------ list page ------ */
export const useTests = (params: { suite_id?: number; search?: string; tag?: string; skip?: number; limit?: number } = {}) => {
  const { currentOrg } = useSessionCtx();

  return useQuery({
    queryKey: ['tests', currentOrg?.id, params],
    queryFn: () => api.fetchTests({
      ...params,
      suiteId: params.suite_id
    }),
    enabled: !!currentOrg
  });
};

/* ------ details page ---- */
export interface TestData {
  test: any | null | undefined;
  yaml: string | null | undefined;
  has_draft: boolean | undefined;
  steps: any[];
}

export function useTest(slug: string): UseQueryResult<TestData | null, Error> {
  const { currentOrg } = useSessionCtx();

  return useQuery({
    queryKey: ['test', currentOrg?.id, slug],
    queryFn: async () => {
      if (!slug) return null;

      // Use the new simplified endpoint
      const response = await fetchLatestTest(slug);

      // Transform response to maintain compatibility
      // The response no longer has 'latest_version' field
      return {
        test: response.test,
        yaml: response.yaml,
        has_draft: response.has_draft,
        steps: response.steps || [],
        // Remove version-related fields
      };
    },
    enabled: !!slug && !!currentOrg,
    staleTime: 30000,
  });
}

export const useTestRuns = (slug: string) =>
  useQuery({ queryKey: ['test', slug, 'runs'], queryFn: () => api.fetchRuns(slug), enabled: !!slug });

/* ------ writes ---------- */
export const useCreateTest = () => {
  const qc = useQueryClient();
  const { currentOrg } = useSessionCtx();

  return useMutation({
    mutationFn: (body: TestCaseCreate) => api.createTest(body),
    onSuccess: () => {
      toast.success('Created. Redirecting to studio');
      qc.invalidateQueries({ queryKey: ['tests', currentOrg?.id] });
    },
    onError: (e: Error) => {
      toast.error(e.message);
    },
  });
};

export const useCreateTestVersionDirect = () => {
  const qc = useQueryClient();
  const { currentOrg } = useSessionCtx();

  return useMutation({
    mutationFn: (body: TestVersionCreate) => api.createTestVersionDirect(body),
    onSuccess: () => {
      toast.success('Test saved successfully');
      qc.invalidateQueries({ queryKey: ['tests', currentOrg?.id] });
    },
    onError: (e: Error) => {
      toast.error(`Failed to save test: ${e.message}`);
    },
  });
};

export const useDeleteDraftStep = (slug: string) => {
  return useMutation({
    mutationFn: (stepId: string) => api.deleteDraftStep(slug, stepId),
  });
};

export const useUpdateTest = (slug: string) => {
  const qc = useQueryClient();
  const { currentOrg } = useSessionCtx();

  return useMutation({
    mutationFn: (body: TestVersionCreate) => api.updateTest(slug, body),
    onSuccess: () => {
      toast.success('Test saved successfully');
      qc.invalidateQueries({ queryKey: ['test', currentOrg?.id, slug] });
      qc.invalidateQueries({ queryKey: ['tests', currentOrg?.id] });
    },
    onError: (e: Error) => {
      toast.error(`Failed to save test: ${e.message}`);
    },
  });
};

export const useUpdateTestMetadata = () => {
  const qc = useQueryClient();
  const { currentOrg } = useSessionCtx();

  return useMutation({
    mutationFn: ({ testId, body }: { testId: number; body: TestCaseUpdate }) =>
      api.updateTestMetadata(testId, body),
    onSuccess: () => {
      toast.success('Test updated successfully');
      qc.invalidateQueries({ queryKey: ['tests', currentOrg?.id] });
      qc.invalidateQueries({ queryKey: ['test', currentOrg?.id] });
    },
    onError: (e: Error) => {
      toast.error(`Failed to update test: ${e.message}`);
    },
  });
};

export const useDeleteTest = () => {
  const qc = useQueryClient();
  const { currentOrg } = useSessionCtx();

  return useMutation({
    mutationFn: (id: number) => api.deleteTest(id),
    onSuccess: () => {
      toast.success('Test deleted successfully');
      qc.invalidateQueries({ queryKey: ['tests', currentOrg?.id] });
    },
    onError: (e: Error) => {
      toast.error(`Failed to delete test: ${e.message}`);
    },
  });
};

export const useDeleteMultipleTests = () => {
  const qc = useQueryClient();
  const { currentOrg } = useSessionCtx();

  return useMutation({
    mutationFn: (testIds: Array<number>) => api.deleteMultipleTests(testIds),
    onSuccess: () => {
      toast.success('Tests deleted successfully');
      qc.invalidateQueries({ queryKey: ['tests', currentOrg?.id] });
    },
    onError: (e: Error) => {
      toast.error(`Failed to delete tests: ${e.message}`);
    },
  });
};

export const useDuplicateTest = () => {
  const qc = useQueryClient();
  const { currentOrg } = useSessionCtx();

  return useMutation({
    mutationFn: (testId: number) => api.duplicateTest(testId),
    onSuccess: () => {
      toast.success('Test duplicated successfully');
      qc.invalidateQueries({ queryKey: ['tests', currentOrg?.id] });
    },
    onError: (e: Error) => {
      toast.error(`Failed to duplicate test: ${e.message}`);
    },
  });
};

export const useRunTest = () => {
  return useMutation({
    mutationFn: ({ testId, payload }: { testId: number; payload: any }) =>
      api.runTest(testId, payload),
    onSuccess: (data) => {
      // Handle both single run and array of runs
      if (Array.isArray(data)) {
        toast.success(`${data.length} test runs queued for scenarios`);
      } else {
        toast.success('Test run queued successfully');
      }
      // We don't invalidate the test query here since the run history will update separately
    },
    onError: (e: Error) => {
      toast.error(`Failed to queue test run: ${e.message}`);
    },
  });
};

// Draft steps hooks
export const useDraftSteps = (slug: string) => {
  const { currentOrg } = useSessionCtx();

  return useQuery({
    queryKey: ['test', currentOrg?.id, slug, 'draftSteps'],
    queryFn: async () => {
      const result = await api.fetchDraftSteps(slug);
      return result;
    },
    enabled: !!slug && !!currentOrg,
  });
};

export const useAddDraftStep = (slug: string) => {
  const qc = useQueryClient();
  const { currentOrg } = useSessionCtx();

  return useMutation({
    mutationFn: (stepDraft: StepDraft) => api.addDraftStep(slug, stepDraft),
    onSuccess: (response) => {
      // Backend returns the canonical list of drafts → replace cache to avoid duplicates
      // Shape: { message: string; drafts: StepDraft[] }
      if (response && typeof response === 'object' && 'drafts' in response) {
        qc.setQueryData(['test', currentOrg?.id, slug, 'draftSteps'], (response as any).drafts ?? []);
      } else {
        // Fallback: refetch instead of risking duplicate optimistic append
        qc.invalidateQueries({ queryKey: ['test', currentOrg?.id, slug, 'draftSteps'] });
      }

      // toast.success('Step draft added');
    },
    onError: (e: Error) => {
      toast.error(e.message);
    },
  });
};

export const useUpdateDraftStep = (slug: string) => {
  const qc = useQueryClient();
  const { currentOrg } = useSessionCtx();

  return useMutation({
    mutationFn: ({ stepId, stepDraft }: { stepId: string; stepDraft: StepDraft }) =>
      api.updateDraftStep(slug, stepId, stepDraft),
    onSuccess: (data, variables) => {
      // Use optimistic update instead of invalidating
      // This prevents refetching and overwriting local changes
      qc.setQueryData(['test', currentOrg?.id, slug, 'draftSteps'], (oldData: StepDraft[] | undefined) => {
        if (!oldData) return oldData;

        // Update the specific step in the cache
        return oldData.map(step =>
          step.payload.id === variables.stepId
            ? variables.stepDraft
            : step
        );
      });

      // Silent update - no toast to avoid spam during typing
    },
    onError: (e: Error) => {
      toast.error(e.message);
    },
  });
};

export function useSaveDraftStepsAsVersion(slug: string) {
  const queryClient = useQueryClient();
  const { currentOrg } = useSessionCtx();

  return useMutation({
    mutationFn: async () => {
      const result = await api.saveDraftStepsAsVersion(slug);
      return result;
    },
    onSuccess: () => {
      // Clear cached data to force refresh
      queryClient.invalidateQueries({ queryKey: ['test', currentOrg?.id, slug] });
      queryClient.invalidateQueries({ queryKey: ['draft-steps', currentOrg?.id, slug] });
      toast.success('Test saved successfully');
    },
    onError: (error) => {
      console.error('Failed to save test:', error);
      toast.error('Failed to save test');
    },
  });
}

export const useAuthSteps = (slug: string) => {
  const { currentOrg } = useSessionCtx();

  return useQuery({
    queryKey: ['test', currentOrg?.id, slug, 'authSteps'],
    queryFn: () => api.fetchAuthSteps(slug),
    enabled: !!slug && !!currentOrg,
  });
};

export const useUpdateAuthModule = (slug: string) => {
  const qc = useQueryClient();
  const { currentOrg } = useSessionCtx();

  return useMutation({
    mutationFn: (authModuleId: number | null) => api.updateAuthModule(slug, authModuleId),
    onSuccess: () => {
      toast.success('Auth module updated');
      qc.invalidateQueries({ queryKey: ['test', currentOrg?.id, slug, 'authSteps'] });
      qc.invalidateQueries({ queryKey: ['test', currentOrg?.id, slug] });
    },
    onError: (e: Error) => {
      toast.error(e.message);
    },
  });
};

/* ------ file associations ------ */
export const useAssociateFilesWithTest = () => {
  const qc = useQueryClient();
  const { currentOrg } = useSessionCtx();

  return useMutation({
    mutationFn: ({ testId, fileIds }: { testId: number; fileIds: string[] }) =>
      api.associateFilesWithTest(testId, fileIds),
    onSuccess: () => {
      toast.success('Files associated with test');
      qc.invalidateQueries({ queryKey: ['test', currentOrg?.id] });
      qc.invalidateQueries({ queryKey: ['files'] });
    },
    onError: (e: Error) => {
      toast.error(`Failed to associate files: ${e.message}`);
    },
  });
};

export const useRemoveFileFromTest = () => {
  const qc = useQueryClient();
  const { currentOrg } = useSessionCtx();

  return useMutation({
    mutationFn: ({ testId, fileId }: { testId: number; fileId: number }) =>
      api.removeFileFromTest(testId, fileId),
    onSuccess: () => {
      toast.success('File removed from test');
      qc.invalidateQueries({ queryKey: ['test', currentOrg?.id] });
      qc.invalidateQueries({ queryKey: ['files'] });
    },
    onError: (e: Error) => {
      toast.error(`Failed to remove file: ${e.message}`);
    },
  });
};

/* ------ step modules ------ */
export const useStepModules = () =>
  useQuery({
    queryKey: ['stepModules'],
    queryFn: () => api.fetchStepModules()
  });

export { useDevBranchStatus } from './useDevBranchStatus';

/* ------ dev branch configuration ------ */
export const useConfigureDevBranch = () => {
  const qc = useQueryClient();
  const testsApi = makeClient(TestsApi);
  const { currentOrg } = useSessionCtx();

  return useMutation({
    mutationFn: ({ testId, config }: {
      testId: number;
      config: DevBranchConfig
    }) => testsApi.configureDevBranchApiV1TestsTestIdDevBranchPost({ testId, devBranchConfig: config }),
    onSuccess: () => {
      toast.success('Development branch configuration saved');
      qc.invalidateQueries({ queryKey: ['test', currentOrg?.id] });
      qc.invalidateQueries({ queryKey: ['tests', currentOrg?.id] });
    },
    onError: (e: Error) => {
      toast.error(`Failed to save configuration: ${e.message}`);
    },
  });
};

export const useTestScenarioLinks = (testId: number) => {
  const scenarioTablesApi = makeClient(ScenarioTablesApi);
  return useQuery({
    queryKey: ['testScenarioLinks', testId],
    queryFn: () => scenarioTablesApi.getTestScenarioTablesApiV1ScenarioTablesTestsTestIdLinksGet({ testId }),
    enabled: testId > 0,
  });
};
