import type { Page } from "playwright";
import { metrics } from "./metrics.js";

export interface ElementProperties {
  tagName?: string;
  textContent?: string;
  isVisible?: boolean;
  href?: string;
  value?: string;
  placeholder?: string;
  ariaLabel?: string;
  [key: string]: unknown;
}

export interface CachedSelector {
  selector: string;
  properties?: ElementProperties;
  elementProps?: ElementProperties; // Legacy field for compatibility
  cacheKey?: string;
  timestamp: number;
}

export class ElementCache {
  private readonly cache = new Map<string, CachedSelector>();
  private readonly negativeCache = new Map<string, number>(); // Store NOT_FOUND results
  private readonly accessOrder: string[] = []; // Track LRU order
  private readonly maxAge = 5 * 60 * 1000; // 5 minutes
  private readonly negativeMaxAge = 30 * 1000; // 30 seconds for negative cache
  private readonly maxKeys = Number(process.env['ELEMENT_CACHE_MAX_KEYS']) || 2000;

  /**
   * Check if a key is in the negative cache
   */
  isNotFound(key: string): boolean {
    const timestamp = this.negativeCache.get(key);
    if (!timestamp) return false;

    // Check if negative cache entry is expired
    if (Date.now() - timestamp > this.negativeMaxAge) {
      this.negativeCache.delete(key);
      return false;
    }

    return true;
  }

  /**
   * Add a key to the negative cache
   */
  setNotFound(key: string): void {
    this.negativeCache.set(key, Date.now());
  }

  /**
   * Update LRU access order
   */
  private updateAccessOrder(key: string): void {
    const index = this.accessOrder.indexOf(key);
    if (index > -1) {
      this.accessOrder.splice(index, 1);
    }
    this.accessOrder.push(key);
  }

  /**
   * Evict least recently used items if cache is full
   */
  private evictLRU(): void {
    while (this.cache.size >= this.maxKeys && this.accessOrder.length > 0) {
      const oldestKey = this.accessOrder.shift();
      if (oldestKey && this.cache.has(oldestKey)) {
        this.cache.delete(oldestKey);
      }
    }
  }

  /**
   * Get a cached selector
   */
  get(key: string): CachedSelector | undefined {
    // Check negative cache first
    if (this.isNotFound(key)) {
      metrics.recordNegativeCacheHit();
      return undefined;
    }

    const cached = this.cache.get(key);
    if (!cached) {
      metrics.recordCacheAccess(false);
      return undefined;
    }

    // Check if cache entry is too old
    if (Date.now() - cached.timestamp > this.maxAge) {
      this.cache.delete(key);
      const index = this.accessOrder.indexOf(key);
      if (index > -1) {
        this.accessOrder.splice(index, 1);
      }
      return undefined;
    }

    // Update LRU order on access
    this.updateAccessOrder(key);
    metrics.recordCacheAccess(true);
    return cached;
  }

  /**
   * Store a selector in the cache
   */
  set(key: string, selector: string, properties?: ElementProperties): string {
    // Evict LRU items if cache is full
    this.evictLRU();

    // Remove from negative cache if it exists
    this.negativeCache.delete(key);

    const cachedData: CachedSelector = {
      selector,
      properties: properties || {},
      cacheKey: key,
      timestamp: Date.now(),
    };

    if (properties) {
      cachedData.elementProps = properties;
    }

    this.cache.set(key, cachedData);

    // Update LRU order
    this.updateAccessOrder(key);

    return key;
  }

  /**
   * Validate that a cached selector still points to the expected element
   */
  async validate(page: Page, cached: CachedSelector): Promise<boolean> {
    try {
      const element = await page.$(cached.selector);
      if (!element) return false;

      // Use properties field (fallback to elementProps for compatibility)
      const props = cached.properties || cached.elementProps;
      if (!props) return true;

      // Check if element is still visible
      const isVisible = await element.isVisible();
      if (props.isVisible !== undefined && isVisible !== props.isVisible) {
        return false;
      }

      // Check if text content matches (if it was cached)
      // Only check first 40 characters to handle dynamic content
      if (props.textContent !== undefined) {
        const currentText = await element.textContent();
        const cachedPrefix = props.textContent.substring(0, 40);
        const currentPrefix = currentText?.substring(0, 40) || "";
        if (currentPrefix !== cachedPrefix) {
          return false;
        }
      }

      // Check tag name
      if (props.tagName !== undefined) {
        const tagName = await element.evaluate((el) => el.tagName.toLowerCase());
        if (tagName !== props.tagName?.toLowerCase()) {
          return false;
        }
      }

      // Check href for links
      if (props.href !== undefined) {
        const href = await element.getAttribute("href");
        if (href !== props.href) {
          return false;
        }
      }

      // Check value for inputs
      if (props.value !== undefined) {
        const value = await element.inputValue().catch(() => null);
        if (value !== props.value) {
          return false;
        }
      }

      // Check aria-label
      if (props.ariaLabel !== undefined) {
        const ariaLabel = await element.getAttribute("aria-label");
        if (ariaLabel !== props.ariaLabel) {
          return false;
        }
      }

      return true;
    } catch (error) {
      console.error("[ElementCache] Validation error:", error);
      return false;
    }
  }

  /**
   * Clear the entire cache
   */
  clear(): void {
    this.cache.clear();
    this.negativeCache.clear();
    this.accessOrder.length = 0;
  }

  /**
   * Get cache statistics
   */
  getStats(): { size: number; negativeSize: number; maxKeys: number } {
    return {
      size: this.cache.size,
      negativeSize: this.negativeCache.size,
      maxKeys: this.maxKeys,
    };
  }

  /**
   * Remove stale entries
   */
  prune(): void {
    const now = Date.now();

    // Prune positive cache
    for (const [key, cached] of this.cache.entries()) {
      if (now - cached.timestamp > this.maxAge) {
        this.cache.delete(key);
      }
    }

    // Prune negative cache
    for (const [key, timestamp] of this.negativeCache.entries()) {
      if (now - timestamp > this.negativeMaxAge) {
        this.negativeCache.delete(key);
      }
    }
  }

  /**
   * Get cache statistics
   */
  stats(): { size: number; keys: string[]; negativeSize: number; negativeKeys: string[] } {
    return {
      size: this.cache.size,
      keys: Array.from(this.cache.keys()),
      negativeSize: this.negativeCache.size,
      negativeKeys: Array.from(this.negativeCache.keys()),
    };
  }
}
