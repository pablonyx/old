import { TokenStorage } from './TokenStorage.js';

interface RequestOptions extends RequestInit {
  skipAuth?: boolean;
}

export class AuthenticatedClient {
  private apiUrl: string;
  private storage: TokenStorage;

  constructor(apiUrl: string) {
    this.apiUrl = apiUrl;
    this.storage = new TokenStorage(apiUrl);
  }

  async request(endpoint: string, options: RequestOptions = {}): Promise<Response> {
    const { skipAuth = false, ...fetchOptions } = options;

    // Build full URL
    const url = endpoint.startsWith('http') ? endpoint : `${this.apiUrl}${endpoint}`;

    // Add authentication header if not skipped
    if (!skipAuth) {
      const tokens = await this.storage.getTokens();
      if (!tokens) {
        throw new Error('Not authenticated. Please run "keystone init" to authenticate.');
      }

      fetchOptions.headers = {
        ...fetchOptions.headers,
        'Authorization': `Bearer ${tokens.access_token}`
      };
    }

    // Make the request
    const response = await fetch(url, fetchOptions);

    // Handle 401 errors
    if (response.status === 401 && !skipAuth) {
      // Clear invalid tokens
      await this.storage.clear();
      throw new Error('Authentication failed. Please run "keystone init" to re-authenticate.');
    }

    return response;
  }

  async get(endpoint: string, options?: RequestOptions): Promise<Response> {
    return this.request(endpoint, { ...options, method: 'GET' });
  }

  async post(endpoint: string, body?: any, options?: RequestOptions): Promise<Response> {
    const requestOptions: RequestOptions = {
      ...options,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...options?.headers
      }
    };

    if (body !== undefined) {
      requestOptions.body = JSON.stringify(body);
    }

    return this.request(endpoint, requestOptions);
  }

  async put(endpoint: string, body?: any, options?: RequestOptions): Promise<Response> {
    const requestOptions: RequestOptions = {
      ...options,
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        ...options?.headers
      }
    };

    if (body !== undefined) {
      requestOptions.body = JSON.stringify(body);
    }

    return this.request(endpoint, requestOptions);
  }

  async patch(endpoint: string, body?: any, options?: RequestOptions): Promise<Response> {
    const requestOptions: RequestOptions = {
      ...options,
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        ...options?.headers
      }
    };

    if (body !== undefined) {
      requestOptions.body = JSON.stringify(body);
    }

    return this.request(endpoint, requestOptions);
  }

  async delete(endpoint: string, options?: RequestOptions): Promise<Response> {
    return this.request(endpoint, { ...options, method: 'DELETE' });
  }

  // Convenience method for JSON responses
  async json<T>(endpoint: string, options?: RequestOptions): Promise<T> {
    const response = await this.get(endpoint, options);

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`API request failed: ${response.status} - ${error}`);
    }

    return response.json() as Promise<T>;
  }

  // Check if authenticated
  async isAuthenticated(): Promise<boolean> {
    const tokens = await this.storage.getTokens();
    return tokens !== null;
  }

  // Get current session info
  async getSession(): Promise<any> {
    try {
      return await this.json('/api/v1/cli/session');
    } catch (error) {
      console.error('Failed to get session:', error);
      return null;
    }
  }

  // Logout and clear tokens
  async logout(): Promise<void> {
    const tokens = await this.storage.getTokens();

    if (tokens) {
      try {
        await this.post('/api/v1/cli/token/revoke', {
          token: tokens.refresh_token,
          token_type_hint: 'refresh_token'
        });
      } catch {
        // Ignore revocation errors
      }
    }

    await this.storage.clear();
  }
}
