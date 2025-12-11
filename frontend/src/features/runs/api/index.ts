import { makeClient } from '@/shared/api/client';
import { buildWebSocketUrl } from '@/shared/api/websocket';
import {
  RunsApi,
  RunRequestPayload,
} from '@/generated';

const sdk = makeClient(RunsApi);

/**
 * NOTE: This file will be refactored to use auto-generated clients.
 * Example of the final pattern:
 *
 * ```ts
 * import { http } from "@shared/api";
 * import { Configuration, RunsApi, type RunsApiListRunsRequest } from "@/generated";
 *
 * const api = new RunsApi(new Configuration({ basePath: http.defaults.baseURL }), undefined, http);
 *
 * export const fetchRuns = (params: RunsApiListRunsRequest) => api.listRuns(params);
 * ```
 */

// Define API endpoints for the runs feature

// Create a new run
export const createRun = (payload: RunRequestPayload) =>
  sdk.scheduleSingleRunApiV1RunsPost({ runRequestPayload: payload });

// Get a run by ID
export const fetchRun = (runId: string) =>
  sdk.getRunByIdApiV1RunsRunIdGet({ runId });

// Get WebSocket URL for real-time run updates
export const getRunWebSocketUrl = (runId: string): string => {
  return buildWebSocketUrl(`/ws/runs/${runId}`);
};

// Get current execution state for a running test
// TODO: Replace with generated SDK method once backend is running
export const fetchExecutionState = async (runId: string) => {
  const response = await fetch(`/api/v1/runs/${runId}/execution-state`);
  if (!response.ok) {
    throw new Error('Failed to fetch execution state');
  }
  return response.json();
};

// ============= REPLAY API ENDPOINTS =============

// Get replay manifest with step metadata
export const fetchReplayManifest = (runId: string) =>
  sdk.getReplayManifestEndpointApiV1RunsRunIdReplayManifestGet({ runId });

// Get frame by number (returns redirect to pre-signed S3 URL)
export const fetchFrame = (runId: string, frameNumber: number) =>
  sdk.getFrameApiV1RunsRunIdReplayFramesFrameNumberGet({
    runId,
    frameNumber
  });

// Get frame manifest
export const fetchFrameManifest = (runId: string) =>
  sdk.getFrameManifestApiV1RunsRunIdReplayFramesManifestGet({ runId });

// Get timeline data
export const fetchTimeline = (runId: string) =>
  sdk.getReplayTimelineApiV1RunsRunIdReplayTimelineGet({ runId });

// Get screenshot (returns redirect to pre-signed S3 URL)
export const fetchScreenshot = (runId: string, stepId: string, timing: 'before' | 'after') =>
  sdk.getScreenshotApiV1RunsRunIdReplayScreenshotStepIdTimingGet({
    runId,
    stepId,
    timing
  });

// Get HAR network data
export const fetchNetworkData = (runId: string) =>
  sdk.getNetworkHarApiV1RunsRunIdReplayNetworkGet({ runId });

// Get console logs (NDJSON format)
export const fetchConsoleLogs = (runId: string) =>
  sdk.getConsoleLogsEndpointApiV1RunsRunIdReplayConsoleGet({ runId });

// ============= LEGACY ENDPOINTS =============

// Get run logs (legacy)
export const fetchRunLogs = (runId: string) =>
  sdk.getRunLogsApiV1RunsRunIdLogsGet({ runId });

// Get run network (legacy)
export const fetchRunNetwork = (runId: string) =>
  sdk.getRunNetworkApiV1RunsRunIdNetworkGet({ runId });

export { sdk as _sdk };
