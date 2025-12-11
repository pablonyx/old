/**
 * Shared URL utilities for validation, formatting, and favicon retrieval
 */

/**
 * Validates if a string is a properly formatted URL
 */
export function isValidUrl(url: string): boolean {
  try {
    new URL(url);
    return true;
  } catch {
    // Try with https:// prefix
    try {
      new URL(`https://${url}`);
      return true;
    } catch {
      return false;
    }
  }
}

/**
 * Formats a URL to ensure it has a protocol
 * Adds https:// if no protocol is specified
 */
export function formatUrl(url: string): string {
  const trimmed = url.trim();

  if (!trimmed) {
    return '';
  }

  // If already has protocol, return as is
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return trimmed;
  }

  // Add https:// by default
  return `https://${trimmed}`;
}

/**
 * Normalizes a URL for comparison
 * Removes trailing slashes and lowercases the domain
 */
export function normalizeUrl(url: string): string {
  try {
    const formatted = formatUrl(url);
    const urlObj = new URL(formatted);

    // Lowercase the host
    urlObj.host = urlObj.host.toLowerCase();

    // Remove trailing slash from pathname if it's just '/'
    if (urlObj.pathname === '/') {
      urlObj.pathname = '';
    }

    return urlObj.toString();
  } catch {
    return url;
  }
}

/**
 * Gets the favicon URL for a given URL
 * Uses Google's favicon service as a fallback
 */
export function getFaviconUrl(url: string): string {
  try {
    const formatted = formatUrl(url);
    const urlObj = new URL(formatted);
    const domain = urlObj.hostname;

    // Use Google's favicon service which provides reliable favicons for most domains
    const googleFavicon = `https://www.google.com/s2/favicons?domain=${domain}&sz=16`;

    return googleFavicon;
  } catch {
    // Return a default icon URL or empty string
    return '';
  }
}

/**
 * Extracts the domain from a URL
 */
export function getDomain(url: string): string {
  try {
    const formatted = formatUrl(url);
    const urlObj = new URL(formatted);
    return urlObj.hostname;
  } catch {
    return url;
  }
}

/**
 * Checks if two URLs point to the same origin
 */
export function isSameOrigin(url1: string, url2: string): boolean {
  try {
    const formatted1 = formatUrl(url1);
    const formatted2 = formatUrl(url2);
    const urlObj1 = new URL(formatted1);
    const urlObj2 = new URL(formatted2);

    return urlObj1.origin === urlObj2.origin;
  } catch {
    return false;
  }
}

/**
 * Validates and formats a URL in one step
 * Returns null if the URL is invalid
 */
export function validateAndFormatUrl(url: string): string | null {
  const formatted = formatUrl(url);

  if (isValidUrl(formatted)) {
    return formatted;
  }

  return null;
}

/**
 * Validates a URL for test creation
 * Rejects localhost, private IPs, and other invalid test URLs
 * Returns an object with validation result and error message
 */
export function validateTestUrl(url: string): { isValid: boolean; error?: string } {
  const formatted = formatUrl(url);

  // First check if it's a valid URL at all
  if (!isValidUrl(formatted)) {
    return { isValid: false, error: 'Please enter a valid URL' };
  }

  try {
    const urlObj = new URL(formatted);
    const hostname = urlObj.hostname.toLowerCase();

    // Reject localhost and its variations
    if (hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]') {
      return { isValid: false, error: 'localhost URLs are not allowed for testing' };
    }

    // Reject private IP addresses (RFC 1918)
    const ipPattern = /^(\d{1,3}\.){3}\d{1,3}$/;
    if (ipPattern.test(hostname)) {
      const parts = hostname.split('.').map(Number);

      // 10.0.0.0/8
      if (parts[0] === 10) {
        return { isValid: false, error: 'Private IP addresses are not allowed for testing' };
      }

      // 172.16.0.0/12
      if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) {
        return { isValid: false, error: 'Private IP addresses are not allowed for testing' };
      }

      // 192.168.0.0/16
      if (parts[0] === 192 && parts[1] === 168) {
        return { isValid: false, error: 'Private IP addresses are not allowed for testing' };
      }
    }

    // Reject .local domains (often used for local development)
    if (hostname.endsWith('.local')) {
      return { isValid: false, error: 'Local development domains (.local) are not allowed for testing' };
    }

    // Reject file:// protocol
    if (urlObj.protocol === 'file:') {
      return { isValid: false, error: 'File URLs are not allowed for testing' };
    }

    // Only allow http and https protocols
    if (urlObj.protocol !== 'http:' && urlObj.protocol !== 'https:') {
      return { isValid: false, error: 'Only HTTP and HTTPS URLs are allowed' };
    }

    // Reject URLs with ports commonly used for local development
    const devPorts = ['3000', '3001', '4200', '5000', '5173', '8000', '8080', '8888', '9000'];
    if (urlObj.port && devPorts.includes(urlObj.port)) {
      return { isValid: false, error: `Port ${urlObj.port} is commonly used for local development and not allowed` };
    }

    return { isValid: true };
  } catch {
    return { isValid: false, error: 'Invalid URL format' };
  }
}
