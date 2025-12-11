import { makeClient } from '@/shared/api/client';
import { WorkerApi } from '@/generated';

const sdk = makeClient(WorkerApi);

/**
 * Get available CLI proxies for the current organization
 */
export const fetchAvailableProxies = () =>
  sdk.getAvailableProxiesApiV1ProxyAvailableGet();

/**
 * Assign a session to an available proxy
 */
export const assignProxyToSession = (sessionId: string) =>
  sdk.assignProxySessionApiV1ProxySessionSessionIdPost({ sessionId });

export { sdk as _sdk };
