/**
 * Email parsing utilities for extracting verification codes, links, and other data
 */

// Common verification code patterns
const CODE_PATTERNS = [
  /\b\d{6}\b/,                          // 6-digit codes (most common)
  /\b\d{4}\b/,                          // 4-digit codes
  /\b[A-Z0-9]{6,8}\b/,                  // Alphanumeric codes
  /code[:\s]+([A-Z0-9]{4,8})/i,         // "code: XXXX" format
  /verification[:\s]+(\d{4,6})/i,       // "verification: 123456" format
  /pin[:\s]+(\d{4,6})/i,                // "PIN: 1234" format
  /otp[:\s]+(\d{4,6})/i,                // "OTP: 123456" format
];

/**
 * Extract verification code from email text
 * @param {string} text - Email body text (can be plain text or HTML)
 * @returns {string|null} - The extracted code or null if not found
 */
export function extractVerificationCode(text) {
  console.log('extractVerificationCode', text);
  if (!text) return null;

  // Remove HTML tags to work with plain text
  const plainText = text.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');

  for (const pattern of CODE_PATTERNS) {
    const match = plainText.match(pattern);
    if (match) {
      // Return captured group if exists, otherwise the full match
      return match[1] || match[0];
    }
  }

  return null;
}

/**
 * Extract links from HTML email content
 * @param {string} html - HTML email body
 * @returns {Array<{href: string, text: string}>} - Array of link objects
 */
export function extractLinks(html) {
  if (!html) return [];

  const links = [];

  // Extract anchor tag links
  const linkRegex = /<a[^>]+href=["']([^"']+)["'][^>]*>([^<]+)<\/a>/gi;
  let match;

  while ((match = linkRegex.exec(html)) !== null) {
    links.push({
      href: match[1],
      text: match[2].trim().replace(/<[^>]*>/g, '') // Strip any inner HTML
    });
  }

  // Also extract plain text URLs that might not be in anchor tags
  const urlRegex = /https?:\/\/[^\s<>"']+/gi;
  const plainUrls = [];

  while ((match = urlRegex.exec(html)) !== null) {
    const url = match[0];
    // Only add if not already found in anchor tags
    if (!links.find(l => l.href === url)) {
      plainUrls.push({
        href: url,
        text: 'Link' // Default text for plain URLs
      });
    }
  }

  // Return plain text URLs first, then anchor tag links
  return [...plainUrls, ...links];
}

/**
 * Find a link by its text content
 * @param {Array<{href: string, text: string}>} links - Array of link objects
 * @param {string} searchText - Text to search for in link text
 * @returns {{href: string, text: string}|null} - The matching link or null
 */
export function findLinkByText(links, searchText) {
  if (!searchText) return links[0] || null;

  const lowerSearch = searchText.toLowerCase();

  // First try exact match (case insensitive)
  const exactMatch = links.find(l =>
    l.text.toLowerCase() === lowerSearch
  );
  if (exactMatch) return exactMatch;

  // Then try contains match
  const containsMatch = links.find(l =>
    l.text.toLowerCase().includes(lowerSearch)
  );
  if (containsMatch) return containsMatch;

  // Finally try if search text is contained in href
  const hrefMatch = links.find(l =>
    l.href.toLowerCase().includes(lowerSearch)
  );

  return hrefMatch || null;
}

/**
 * Extract custom pattern from email text
 * @param {string} text - Email body text
 * @param {string} pattern - Regular expression pattern as string
 * @returns {string|null} - The extracted match or null
 */
export function extractCustomPattern(text, pattern) {
  if (!text || !pattern) return null;

  try {
    const regex = new RegExp(pattern);
    const match = text.match(regex);

    if (match) {
      // Return first captured group if exists, otherwise full match
      return match[1] || match[0];
    }
  } catch (error) {
    // Invalid regex pattern
    console.error('Invalid regex pattern:', pattern, error);
  }

  return null;
}
