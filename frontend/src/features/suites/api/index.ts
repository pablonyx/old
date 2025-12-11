import { makeClient } from '@/shared/api/client';
import {
  SuitesApi,
  SuiteCreate,
  SuiteUpdate,
  RunRequestPayload,
  BackendAppFeaturesSuitesSchemasScheduleCreate,
  RunStatus
} from '@/generated';

const sdk = makeClient(SuitesApi);

// List all suites
export const fetchSuites = (options: {
  skip?: number;
  limit?: number;
  tag?: string | null;
  search?: string | null;
} = {}) => {
  return sdk.listSuitesApiV1SuitesGet({
    skip: options.skip,
    limit: options.limit,
    tag: options.tag,
    search: options.search
  });
};

// Get a single suite by ID
export const fetchSuite = (suiteId: number) => {
  return sdk.getSuiteApiV1SuitesSuiteIdGet({ suiteId });
};

// Create a new suite
export const createSuite = (data: SuiteCreate) => {
  return sdk.createSuiteApiV1SuitesPost({ suiteCreate: data });
};

// Update an existing suite
export const updateSuite = (suiteId: number, data: SuiteUpdate) => {
  return sdk.updateSuiteApiV1SuitesSuiteIdPatch({ suiteId, suiteUpdate: data });
};

// Delete a suite
export const deleteSuite = (suiteId: number) => {
  return sdk.deleteSuiteRouteApiV1SuitesSuiteIdDelete({ suiteId });
};

// Delete multiple suites
export const deleteMultipleSuites = (suiteIds: Array<number >) => {
  return sdk.deleteMultipleSuitesApiV1SuitesDelete({ requestBody: suiteIds });
};

// Add tests to a suite
export const addTestsToSuite = (suiteId: number, testIds: Array<number>) => {
  return sdk.addTestsToSuiteApiV1SuitesSuiteIdTestsPost({
    suiteId,
    requestBody: testIds
  });
};

// Remove a test from a suite
export const removeTestFromSuite = (suiteId: number, testId: number) => {
  return sdk.removeTestFromSuiteApiV1SuitesSuiteIdTestsTestIdDelete({
    suiteId,
    testId
  });
};

// Create or update a schedule for a suite
export const createOrUpdateSchedule = (suiteId: number, data: BackendAppFeaturesSuitesSchemasScheduleCreate) => {
  return sdk.createOrUpdateScheduleApiV1SuitesSuiteIdSchedulePost({
    suiteId,
    backendAppFeaturesSuitesSchemasScheduleCreate: data
  });
};

// Delete a schedule
export const deleteSchedule = (suiteId: number) => {
  return sdk.deleteScheduleApiV1SuitesSuiteIdScheduleDelete({ suiteId });
};

// Run a suite (schedule background execution)
export const runSuite = (suiteId: number, payload: RunRequestPayload) => {
  return sdk.scheduleSuiteApiV1SuitesSuiteIdRunsPost({
    suiteId: String(suiteId),
    runRequestPayload: payload
  });
};

// Fetch suite runs
export const fetchSuiteRuns = (
  suiteId: number,
  options: {
    limit?: number;
    offset?: number;
    runStatus?: RunStatus | null;
  } = {}
) => {
  return sdk.getSuiteRunsApiV1SuitesSuiteIdRunsGet({
    suiteId,
    limit: options.limit,
    offset: options.offset,
    runStatus: options.runStatus
  });
};

// Fetch a specific suite run
export const fetchSuiteRun = (suiteId: number, suiteRunId: string) => {
  return sdk.getSuiteRunDetailApiV1SuitesSuiteIdRunsSuiteRunIdGet({
    suiteId,
    suiteRunId
  });
};

// Get all test runs for a specific suite run
export const fetchSuiteRunTestRuns = (suiteId: number, suiteRunId: string) => {
  return sdk.getSuiteRunTestRunsApiV1SuitesSuiteIdRunsSuiteRunIdRunsGet({
    suiteId,
    suiteRunId
  });
};

// Export the raw SDK client for advanced usage
export { sdk as _sdk };

export const createSuiteRun = (suiteId: string, payload: RunRequestPayload) =>
  sdk.scheduleSuiteApiV1SuitesSuiteIdRunsPost({
    suiteId,
    runRequestPayload: payload
  });
