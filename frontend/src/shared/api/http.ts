// http.ts (or whatever the filename is)
import axios, { AxiosRequestConfig, AxiosInstance } from 'axios';

// Use relative URL for proxy through Next.js
const apiPath = '/api';

// Create axios instance with defaults
export const http: AxiosInstance = axios.create({
  baseURL: apiPath,           // <— Use relative path that Next.js will proxy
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

// Export configured client
export default http;

// Helper types
export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH';

// Helper methods
export const apiRequest = async <T = any>(
  method: HttpMethod,
  url: string,
  data?: any,
  config?: AxiosRequestConfig
): Promise<T> => {
  try {
    const response = await http.request<T>({
      method,
      url,
      data,
      ...config,
    });
    return response.data;
  } catch (error) {
    throw error;
  }
};
