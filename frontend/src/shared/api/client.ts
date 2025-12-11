// shared/api/client.ts
import { Configuration } from '@/generated';
import axios, { AxiosInstance } from 'axios';

// Use empty basePath since generated API paths already include /api/v1
const apiPath = '';

// OpenAPI-generator wants a "basePath", axios needs "baseURL"
export const apiConfig = new Configuration({ basePath: apiPath });

export const http: AxiosInstance = axios.create({
  baseURL: apiPath,           // <— Use empty basePath to avoid double /api prefix
  withCredentials: true,      // <— still needed for cookies
  headers: { 'Content-Type': 'application/json' },
});

// Add response interceptor for auth errors
http.interceptors.response.use(
  (response) => response,
  (error) => {
    // Only redirect on 401 if we're in a browser
    if (error.response?.status === 401 && typeof window !== 'undefined') {
      console.warn('Authentication required, redirecting to login');

      // Store current URL to redirect back after login
      const returnTo = encodeURIComponent(window.location.pathname + window.location.search);

      // Redirect to login page with returnTo
      window.location.href = `/login?returnTo=${returnTo}`;
    }

    // Re-throw error for other handlers
    return Promise.reject(error);
  }
);

// Factory that wires every generated SDK to the same axios instance
export const makeClient = <
  T extends new (c: Configuration, base?: string, axios?: any) => any,
>(
  Ctor: T,
) => new Ctor(apiConfig, undefined, http) as InstanceType<T>;
