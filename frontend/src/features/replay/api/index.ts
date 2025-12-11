import { makeClient } from '@/shared/api/client';
import { RunsApi } from '@/generated';

const runsApi = makeClient(RunsApi);

// Frame-related APIs
export const fetchFrameManifest = async (runId: string) => {
  const response = await runsApi.getFrameManifestApiV1RunsRunIdReplayFramesManifestGet({
    runId
  });
  return response;
};

export const fetchFrame = async (runId: string, frameNumber: number) => {
  const response = await runsApi.getFrameApiV1RunsRunIdReplayFramesFrameNumberGet({
    runId,
    frameNumber
  });

  // The response might be a redirect URL or actual image data
  // Return the appropriate format
  if (typeof response === 'string') {
    return response;
  }
  // Handle the response based on the actual return type
  return response;
};

// Timeline API
export const fetchReplayTimeline = async (runId: string) => {
  const response = await runsApi.getReplayTimelineApiV1RunsRunIdReplayTimelineGet({
    runId
  });
  return response;
};

// Rrweb-related APIs
export const fetchRrwebEvents = async (runId: string) => {
  const response = await runsApi.getRrwebRecordingApiV1RunsRunIdReplayRrwebGet({
    runId
  });

  // The response is NDJSON, so we need to parse it
  if (typeof response === 'string') {
    const events = response
      .split('\n')
      .filter(line => line.trim())
      .map(line => {
        try {
          return JSON.parse(line);
        } catch (err) {
          console.error('Failed to parse rrweb event:', err, line);
          return null;
        }
      })
      .filter(Boolean);

    // Ensure events are sorted by timestamp
    events.sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));

    // Check if we have a meta event (type 4) as the first event
    const hasMeta = events[0]?.type === 4;
    if (!hasMeta) {
      console.warn('Missing meta event (type 4) as first event - rrweb player may have issues');
    }

    return events;
  }

  // If it's already parsed, return as is
  return response;
};

export const fetchReplayManifest = async (runId: string) => {
  const response = await runsApi.getReplayManifestEndpointApiV1RunsRunIdReplayManifestGet({
    runId
  });
  return response;
};

// Console logs API
export const fetchConsoleLogs = async (runId: string) => {
  const response = await runsApi.getConsoleLogsEndpointApiV1RunsRunIdReplayConsoleGet({
    runId
  });
  return response;
};

// Network HAR API
export const fetchNetworkHar = async (runId: string) => {
  const response = await runsApi.getNetworkHarApiV1RunsRunIdReplayNetworkGet({
    runId
  });
  return response;
};

// Screenshot API
export const fetchScreenshot = async (runId: string, stepId: string, timing: string) => {
  const response = await runsApi.getScreenshotApiV1RunsRunIdReplayScreenshotStepIdTimingGet({
    runId,
    stepId,
    timing
  });
  return response;
};
