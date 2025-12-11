import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { INTERNAL_URL } from './constants';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Builds a WebSocket URL with the correct host based on environment
 */
export const buildWsUrl = (path: string): string => {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';

  // In production, we need to connect to api.withkeystone.com instead of app.withkeystone.com
  const host = process.env.NEXT_PUBLIC_API_HOST ??
    (window.location.hostname === 'localhost'
      ? 'localhost:8000'  // Use port 8000 in local dev
      : window.location.hostname.replace(/^app\./, 'api.')); // In prod, switch app. to api.

  // Ensure the backend prefix matches what FastAPI exposes (see main.py)
  const normalizedPath = path.startsWith('/api/v1') ? path : `/api/v1${path}`;

  return `${proto}//${host}${normalizedPath}`;
};


export function buildUrl(path: string) {
  if (path.startsWith('/')) {
    return `${INTERNAL_URL}${path}`;
  }
  return `${INTERNAL_URL}/${path}`;
}
