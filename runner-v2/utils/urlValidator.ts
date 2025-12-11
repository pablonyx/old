/**
 * URL validation utilities for preventing navigation to broken/inaccessible URLs
 */

export interface UrlValidationResult {
  isValid: boolean;
  reason?: string;
  suggestion?: string;
}

/**
 * List of blocked hostnames that are commonly broken in test environments
 */
const BLOCKED_HOSTNAMES = [
  'localhost',
  '127.0.0.1',
  '0.0.0.0',
  '::1',  // IPv6 localhost
];

/**
 * List of blocked ports that are commonly used for development
 */
const BLOCKED_PORTS = [
  '3000', '3001', '3002', '3003', // React dev servers
  '4200', '4201', // Angular dev servers
  '8080', '8081', '8082', // Common dev servers
  '5000', '5001', '5173', // Vite, Flask, etc
  '9000', '9001', // Various dev servers
];

/**
 * Validates if a URL is safe to navigate to
 * @param url The URL to validate
 * @returns Validation result with reason if invalid
 */
export function validateNavigationUrl(url: string): UrlValidationResult {
  try {
    // Handle relative URLs - they're always valid
    if (!url.startsWith('http://') && !url.startsWith('https://') && !url.startsWith('file://')) {
      return { isValid: true };
    }

    const parsedUrl = new URL(url);

    // Check for blocked hostnames
    const hostname = parsedUrl.hostname.toLowerCase();
    if (BLOCKED_HOSTNAMES.includes(hostname)) {
      return {
        isValid: false,
        reason: `Navigation to ${hostname} is blocked. This typically indicates a local development server that may not be running.`,
        suggestion: `Please ensure your local development server is running, or use a publicly accessible URL for testing.`
      };
    }

    // Check for blocked ports
    if (parsedUrl.port && BLOCKED_PORTS.includes(parsedUrl.port)) {
      return {
        isValid: false,
        reason: `Navigation to port ${parsedUrl.port} is blocked. This is commonly used for local development servers.`,
        suggestion: `Please ensure your development server is running on port ${parsedUrl.port}, or use a different URL.`
      };
    }

    // Check for file:// protocol (often problematic)
    if (parsedUrl.protocol === 'file:') {
      return {
        isValid: false,
        reason: 'Navigation to file:// URLs is not supported in automated testing.',
        suggestion: 'Please use an HTTP(S) URL or serve your files through a web server.'
      };
    }

    // Additional check for local network IPs (192.168.x.x, 10.x.x.x, 172.16-31.x.x)
    const ipPattern = /^(192\.168\.|10\.|172\.(1[6-9]|2[0-9]|3[0-1])\.)/;
    if (ipPattern.test(hostname)) {
      return {
        isValid: false,
        reason: `Navigation to local network IP ${hostname} is blocked.`,
        suggestion: 'Please use a publicly accessible URL or ensure you are on the same network as the target server.'
      };
    }

    return { isValid: true };
  } catch (error) {
    // If URL parsing fails, it's probably invalid
    return {
      isValid: false,
      reason: 'Invalid URL format.',
      suggestion: 'Please provide a valid URL starting with http:// or https://'
    };
  }
}

/**
 * Checks if URL validation should be skipped (e.g., for certain test environments)
 */
export function shouldSkipUrlValidation(): boolean {
  // Allow override via environment variable
  return process.env['SKIP_URL_VALIDATION'] === 'true' ||
         process.env['ALLOW_LOCALHOST'] === 'true';
}
