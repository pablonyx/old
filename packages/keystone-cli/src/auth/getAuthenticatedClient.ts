import { AuthenticatedClient } from './AuthenticatedClient.js';
import { TokenStorage } from './TokenStorage.js';

export interface AuthConfig {
  apiUrl?: string;
  frontendUrl?: string;
}

/**
 * Get an authenticated client using stored JWT tokens.
 * Throws an error if the user is not authenticated.
 */
export async function getAuthenticatedClient(config?: AuthConfig): Promise<AuthenticatedClient> {
  const apiUrl = config?.apiUrl || process.env.KEYSTONE_API_URL || 'https://api.withkeystone.com';
  const tokenStorage = new TokenStorage(apiUrl);
  const tokens = await tokenStorage.getTokens();

  if (!tokens) {
    throw new Error('Not authenticated. Please run "keystone init" to login.');
  }

  return new AuthenticatedClient(apiUrl);
}

/**
 * Check if the user is authenticated
 */
export async function isAuthenticated(): Promise<boolean> {
  const apiUrl = process.env.KEYSTONE_API_URL || 'https://api.withkeystone.com';
  const tokenStorage = new TokenStorage(apiUrl);
  const tokens = await tokenStorage.getTokens();
  return tokens !== null;
}

/**
 * Get the current access token if authenticated
 */
export async function getAccessToken(): Promise<string | null> {
  const apiUrl = process.env.KEYSTONE_API_URL || 'https://api.withkeystone.com';
  const tokenStorage = new TokenStorage(apiUrl);
  const tokens = await tokenStorage.getTokens();
  return tokens?.access_token || null;
}
