import { makeClient } from '@/shared/api/client';
import { WorkerApi } from '@/generated';
import { http } from '@/shared/api/http';

const sdk = makeClient(WorkerApi);

// Get step metadata and schema
export const fetchStepsMetadata = () =>
  sdk.getStepsMetadataApiV1MetaStepsGet();

// Start a new worker session
// Note: The startUrl parameter is not in the generated API but needed by the studio feature
export const startWorker = async (options?: {
  startUrl?: string;
  testSlug?: string;
  orgId?: number;
}) => {
  // We have to use the raw http client since the generated SDK doesn't support these parameters
  if (options && (options.startUrl || options.testSlug || options.orgId)) {
    const response = await http.post('/api/v1/worker/start', {
      startUrl: options.startUrl,
      testSlug: options.testSlug,
      orgId: options.orgId
    });
    return response.data;
  }
  // Use the generated SDK if no options provided
  return sdk.startWorkerApiV1WorkerStartPost();
};

// Restart a worker session
export const restartWorker = () =>
  sdk.restartWorkerApiV1WorkerRestartPost();

// Stop a worker session
export const stopWorker = (sessionId: string) =>
  sdk.stopWorkerApiV1WorkerSessionIdDelete({ sessionId });

// Assign a proxy to a session
export const assignProxyToSession = (sessionId: string) =>
  sdk.assignProxySessionApiV1ProxySessionSessionIdPost({ sessionId });

// Export the SDK for advanced usage
export { sdk as _sdk };
