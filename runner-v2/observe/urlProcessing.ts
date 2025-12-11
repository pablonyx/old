import type { Page } from "playwright";
import type { Logger } from "../core/context.js";

/**
 * Post-process URLs found in the page to handle various edge cases
 * Ported from Stagehand's URL normalization logic
 */
export class UrlProcessor {
  constructor(private readonly logger: Logger) {}

  /**
   * Process and normalize URLs found in elements
   */
  async processUrls(page: Page, urls: string[]): Promise<string[]> {
    const pageUrl = page.url();
    const baseUrl = new URL(pageUrl);
    const processedUrls: string[] = [];

    for (const url of urls) {
      try {
        const processed = await this.normalizeUrl(url, baseUrl);
        if (processed && this.isValidUrl(processed)) {
          processedUrls.push(processed);
        }
      } catch (error) {
        this.logger.debug("Failed to process URL", { url, error });
      }
    }

    return [...new Set(processedUrls)]; // Remove duplicates
  }

  /**
   * Normalize a URL relative to the base URL
   */
  private normalizeUrl(url: string, baseUrl: URL): string {
    // Handle empty or invalid URLs
    if (!url || url === "#" || url === "javascript:void(0)") {
      return "";
    }

    // Remove leading/trailing whitespace
    url = url.trim();

    // Handle protocol-relative URLs
    if (url.startsWith("//")) {
      return `${baseUrl.protocol}${url}`;
    }

    // Handle absolute URLs
    if (url.match(/^https?:\/\//)) {
      return url;
    }

    // Handle relative URLs
    if (url.startsWith("/")) {
      return `${baseUrl.origin}${url}`;
    }

    // Handle query-only URLs
    if (url.startsWith("?")) {
      return `${baseUrl.origin}${baseUrl.pathname}${url}`;
    }

    // Handle hash-only URLs
    if (url.startsWith("#")) {
      return `${baseUrl.origin}${baseUrl.pathname}${baseUrl.search}${url}`;
    }

    // Handle relative paths
    try {
      const resolved = new URL(url, baseUrl);
      return resolved.toString();
    } catch {
      // If URL constructor fails, try manual resolution
      const pathParts = baseUrl.pathname.split("/");
      pathParts.pop(); // Remove current file
      return `${baseUrl.origin}${pathParts.join("/")}/${url}`;
    }
  }

  /**
   * Check if a URL is valid and should be included
   */
  private isValidUrl(url: string): boolean {
    try {
      const parsed = new URL(url);

      // Filter out non-HTTP(S) protocols
      if (!parsed.protocol.match(/^https?:/)) {
        return false;
      }

      // Filter out common non-navigation patterns
      const invalidPatterns = [
        /\/logout$/,
        /\/signout$/,
        /\/api\//,
        /\.json$/,
        /\.xml$/,
        /\.(jpg|jpeg|png|gif|svg|webp)$/i,
        /\.(pdf|doc|docx|xls|xlsx)$/i,
        /\.(zip|rar|tar|gz)$/i,
      ];

      return !invalidPatterns.some(pattern => pattern.test(url));
    } catch {
      return false;
    }
  }

  /**
   * Extract URLs from link elements
   */
  async extractUrlsFromLinks(page: Page): Promise<string[]> {
    const urls = await page.evaluate(() => {
      const links = Array.from(document.querySelectorAll('a[href]'));
      return links
        .map((link: Element) => link.getAttribute('href'))
        .filter((href): href is string => href !== null);
    });

    return this.processUrls(page, urls);
  }

  /**
   * Extract URLs from buttons and clickable elements
   */
  async extractUrlsFromClickables(page: Page): Promise<string[]> {
    const urls = await page.evaluate(() => {
      const clickables: string[] = [];

      // Check buttons with data attributes
      const buttons = Array.from(document.querySelectorAll('button[data-href], button[data-url]'));
      buttons.forEach((btn: Element) => {
        const href = btn.getAttribute('data-href') || btn.getAttribute('data-url');
        if (href) clickables.push(href);
      });

      // Check elements with onclick handlers that navigate
      const withOnclick = Array.from(document.querySelectorAll('[onclick]'));
      withOnclick.forEach((el: Element) => {
        const onclick = el.getAttribute('onclick');
        if (onclick) {
          // Extract URLs from common navigation patterns
          const patterns = [
            /window\.location\s*=\s*['"]([^'"]+)['"]/,
            /window\.location\.href\s*=\s*['"]([^'"]+)['"]/,
            /location\.href\s*=\s*['"]([^'"]+)['"]/,
            /window\.open\(['"]([^'"]+)['"]/,
          ];

          for (const pattern of patterns) {
            const match = onclick.match(pattern);
            if (match && match[1]) {
              clickables.push(match[1]);
              break;
            }
          }
        }
      });

      return clickables;
    });

    return this.processUrls(page, urls);
  }

  /**
   * Extract URLs from meta tags and structured data
   */
  async extractUrlsFromMeta(page: Page): Promise<string[]> {
    const urls = await page.evaluate(() => {
      const metaUrls: string[] = [];

      // Canonical URL
      const canonical = document.querySelector('link[rel="canonical"]');
      if (canonical) {
        const href = canonical.getAttribute('href');
        if (href) metaUrls.push(href);
      }

      // Open Graph URLs
      const ogUrls = Array.from(document.querySelectorAll('meta[property^="og:url"]'));
      ogUrls.forEach((meta: Element) => {
        const content = meta.getAttribute('content');
        if (content) metaUrls.push(content);
      });

      // Schema.org structured data
      const jsonLdScripts = Array.from(document.querySelectorAll('script[type="application/ld+json"]'));
      jsonLdScripts.forEach((script: Element) => {
        try {
          const data = JSON.parse(script.textContent || '{}');
          const extractUrls = (obj: any): void => {
            if (typeof obj === 'string' && obj.match(/^https?:\/\//)) {
              metaUrls.push(obj);
            } else if (typeof obj === 'object' && obj !== null) {
              Object.values(obj).forEach(extractUrls);
            }
          };
          extractUrls(data);
        } catch {
          // Invalid JSON, skip
        }
      });

      return metaUrls;
    });

    return this.processUrls(page, urls);
  }
}
