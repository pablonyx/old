import { makeClient } from '@/shared/api/client';
import {
  ApiKeysApi,
  ApiKeyCreate,
} from '@/generated';

const sdk = makeClient(ApiKeysApi);

/**
 * Get all API keys for the current organization
 */
export const fetchApiKeys = () => sdk.getOrganizationApiKeysApiV1ApikeysGet();

/**
 * Get a specific API key by ID
 */
export const fetchApiKey = (apiKeyId: number) => sdk.getApiKeyApiV1ApikeysApiKeyIdGet({ apiKeyId });

/**
 * Create a new API key
 */
export const createApiKey = (body: ApiKeyCreate) => sdk.createApiKeyApiV1ApikeysPost({ apiKeyCreate: body });

/**
 * Revoke (delete) an API key
 */
export const revokeApiKey = (apiKeyId: number) => sdk.revokeApiKeyApiV1ApikeysApiKeyIdRevokePost({ apiKeyId });

export const deleteApiKey = (apiKeyId: number) => sdk.deleteApiKeyApiV1ApikeysApiKeyIdDelete({ apiKeyId });

export { sdk as _sdk };
