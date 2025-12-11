// features/tests/api/index.ts
import { makeClient } from '@/shared/api/client';
import {
  TestsApi,
  ListTestsApiV1TestsGetRequest,
  TestCaseCreate,
  TestVersionCreate,
  RunUpdate,
  StepDraft,
  RunRequestPayload,
  BaseUrlCreate,
  BaseUrlUpdate,
  TestCaseUpdate,
  TestCaseRead
} from '@/generated';

const sdk = makeClient(TestsApi);

/* base url queries/mutations -------------------------------- */
export const fetchBaseUrls = () => sdk.listBaseUrlsApiV1TestsBaseUrlsGet();
export const createBaseUrl = (body: BaseUrlCreate) => sdk.createBaseUrlApiV1TestsBaseUrlsPost({ baseUrlCreate: body });
export const updateBaseUrl = (baseUrlId: number, body: BaseUrlUpdate) => sdk.updateBaseUrlApiV1TestsBaseUrlsBaseUrlIdPatch({ baseUrlId, baseUrlUpdate: body });
export const deleteBaseUrl = (baseUrlId: number) => sdk.deleteBaseUrlApiV1TestsBaseUrlsBaseUrlIdDelete({ baseUrlId });

/* queries -------------------------------------------------- */
export const fetchTests = (q: ListTestsApiV1TestsGetRequest = {}) => sdk.listTestsApiV1TestsGet(q);
export const fetchTest = (slug: string) => sdk.getLatestTestVersionApiV1TestsSlugLatestGet({ slug });
export const fetchRuns = (slug: string) => sdk.getTestRunsApiV1TestsSlugRunsGet({ slug });

/* mutations ------------------------------------------------ */
export const createTest = (body: TestCaseCreate) => sdk.createTestCaseApiV1TestsPost({ testCaseCreate: body });
export const updateTest = (slug: string, body: TestVersionCreate) =>
  sdk.saveTestDirectApiV1TestsDirectSavePost({ testVersionCreate: { ...body, slug } });
export const deleteTest = (id: number) => sdk.deleteTestCaseApiV1TestsIdDelete({ id });

// Delete multiple tests
export const deleteMultipleTests = (testIds: Array<number>) =>
  sdk.deleteMultipleTestCasesApiV1TestsDelete({ requestBody: testIds.map(String) });

// Duplicate test - using post request directly until generated client is updated
export const duplicateTest = async (testId: number): Promise<TestCaseRead> => {
  const response = await fetch(`/api/v1/tests/${testId}/duplicate`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    credentials: 'include',
  });

  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.detail || 'Failed to duplicate test');
  }

  return response.json();
};

export const runTest = (testId: number, payload: RunRequestPayload) =>
  sdk.createTestRunApiV1TestsTestIdRunsPost({ testId, runRequestPayload: payload });

export const patchRun = (slug: string, runId: string, body: RunUpdate) =>
  sdk.updateTestRunApiV1TestsSlugRunsRunIdPatch({ slug, runId, runUpdate: body });

// Direct test creation for Studio UI
export const createTestVersionDirect = (body: TestVersionCreate) =>
  sdk.saveTestDirectApiV1TestsDirectSavePost({ testVersionCreate: body });

// Draft steps API
export const deleteDraftStep = (slug: string, stepId: string) => sdk.deleteStepDraftApiV1TestsSlugDraftStepStepIdDelete({ slug, stepId });
export const fetchDraftSteps = (slug: string) => sdk.getDraftStepsApiV1TestsSlugDraftsGet({ slug });
export const addDraftStep = (slug: string, stepDraft: StepDraft) => sdk.addStepDraftApiV1TestsSlugDraftStepPost({ slug, stepDraft });
export const updateDraftStep = (slug: string, stepId: string, stepDraft: StepDraft) => sdk.updateStepDraftEndpointApiV1TestsSlugDraftStepStepIdPut({ slug, stepId, stepDraft });
export const saveDraftStepsAsVersion = (slug: string) => sdk.saveDraftStepsApiV1TestsSlugDraftSavePost({ slug });

// Clear all draft steps
export const clearDraftSteps = (slug: string) => sdk.clearDraftStepsApiV1TestsSlugDraftClearDelete({ slug });

// Fetch latest test version
export const fetchLatestTest = (slug: string) => sdk.getLatestTestVersionApiV1TestsSlugLatestGet({ slug });

export const fetchAuthSteps = (slug: string) =>
  sdk.getAuthStepsApiV1TestsSlugAuthStepsGet({ slug });

export const updateAuthModule = (slug: string, authModuleId: number | null) =>
  sdk.updateAuthModuleApiV1TestsSlugAuthModulePatch({ slug, body: authModuleId });

export const fetchStepModules = () =>
  sdk.listStepModulesApiV1TestsStepModulesGet();

/* file association mutations ------------------------------- */
export const associateFilesWithTest = (testId: number, fileIds: string[]) =>
  sdk.associateFilesWithTestApiV1TestsTestIdFilesPost({ testId, requestBody: fileIds });

export const removeFileFromTest = (testId: number, fileId: number) =>
  sdk.removeFileFromTestApiV1TestsTestIdFilesFileIdDelete({ testId, fileId });

/* raw sdk fallback ----------------------------------------- */
export { sdk as _sdk };      // if some edge/server code needs the full class, import this.

// Update test metadata (not version/steps)
export const updateTestMetadata = (testId: number, body: TestCaseUpdate) =>
  sdk.updateTestMetadataApiV1TestsTestIdPatch({ testId, testCaseUpdate: body });

// Get execution plan for tests
export const getTestExecutionPlan = (testIds: number[]) =>
  sdk.getTestExecutionPlanApiV1TestsExecutePlanPost({ requestBody: testIds });
