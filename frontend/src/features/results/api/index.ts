import { makeClient } from '@/shared/api/client';
import { RunRead, RunsApi, SuitesApi } from '@/generated';
import {
  ResultsListParams
} from '../models';

const runsSdk = makeClient(RunsApi);
const suitesSdk = makeClient(SuitesApi);

/**
 * Fetch a single run by ID
 */
export const fetchRun = async (runId: string): Promise<RunRead> => {
  return await runsSdk.getRunByIdApiV1RunsRunIdGet({ runId });
};

/**
 * Fetch a list of runs with optional filtering
 */
export const fetchRuns = async (params: ResultsListParams = {}): Promise<RunRead[]> => {
  return await runsSdk.listRunsApiV1RunsGet({
    skip: params.skip,
    limit: params.limit,
    testVersionId: params.testVersionId ? parseInt(params.testVersionId) : undefined,
    slug: params.slug,
    status: params.status,
    trigger: params.trigger,
    from: undefined, // from
    to: undefined  // to
  });
};

export const fetchAllSuiteRuns = async (params: {
  skip?: number;
  limit?: number;
  status?: string;
  trigger?: string;
} = {}) => {
  return await runsSdk.listSuiteRunsApiV1RunsSuiteRunsGet({
    skip: params.skip || 0,
    limit: params.limit || 50,
    status: params.status,
    trigger: params.trigger
  });
};

export const fetchSuiteRuns = async (suiteId: number, params: { limit?: number; offset?: number; runStatus?: any } = {}) => {
  return await suitesSdk.getSuiteRunsApiV1SuitesSuiteIdRunsGet({
    suiteId,
    limit: params.limit,
    offset: params.offset,
    runStatus: params.runStatus
  });
};

/**
 * Fetch details for a specific run
 */
export const fetchRunDetail = async (runId: string) => {
  return await runsSdk.getRunByIdApiV1RunsRunIdGet({ runId });
};

/**
 * Fetch a specific suite run
 */
export const fetchSuiteRun = async (suiteId: number, suiteRunId: string) => {
  return await suitesSdk.getSuiteRunDetailApiV1SuitesSuiteIdRunsSuiteRunIdGet({
    suiteId,
    suiteRunId
  });
};

/**
 * Fetch details for a specific suite run (alias for consistency)
 */
export const fetchSuiteRunDetail = fetchSuiteRun;

/**
 * Fetch runs for a specific suite run
 */
export const fetchRunsForSuiteRun = async (suiteId: number, suiteRunId: string) => {
  return await suitesSdk.getSuiteRunTestRunsApiV1SuitesSuiteIdRunsSuiteRunIdRunsGet({
    suiteId,
    suiteRunId
  });
};

// NEW: Replay-related API functions
export const fetchReplayManifest = async (runId: string) => {
  return await runsSdk.getReplayManifestEndpointApiV1RunsRunIdReplayManifestGet({ runId });
};

export const fetchFrameManifest = async (runId: string) => {
  return await runsSdk.getFrameManifestApiV1RunsRunIdReplayFramesManifestGet({ runId });
};

export const fetchReplayTimeline = async (runId: string) => {
  return await runsSdk.getReplayTimelineApiV1RunsRunIdReplayTimelineGet({ runId });
};
