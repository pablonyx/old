import { Redis } from "ioredis";
import type { Page } from "playwright";
import type { CachedSelector, ElementProperties } from "../elementCache.js";
import type { Logger } from "../context.js";

export interface RedisElementCacheConfig {
  redis: Redis;
  keyPrefix?: string;
  ttl?: number; // Time to live in seconds
  logger?: Logger;
}

/**
 * Redis-backed implementation of ElementCache
 * Provides distributed caching with TTL support
 */
export class RedisElementCache {
  private readonly redis: Redis;
  private readonly keyPrefix: string;
  private readonly negativePrefix: string;
  private readonly ttl: number;
  private readonly negativeTtl: number;
  private readonly logger?: Logger;

  constructor(config: RedisElementCacheConfig) {
    this.redis = config.redis;
    this.keyPrefix = config.keyPrefix || "runner:element:";
    this.negativePrefix = (config.keyPrefix || "runner:element:") + "notfound:";
    this.ttl = config.ttl || 3600; // Default 1 hour
    this.negativeTtl = 30; // 30 seconds for negative cache
    if (config.logger) {
      this.logger = config.logger;
    }
  }

  /**
   * Get a cached selector
   */
  async get(key: string): Promise<CachedSelector | null> {
    const redisKey = this.keyPrefix + key;

    try {
      const data = await this.redis.get(redisKey);
      if (!data) return null;

      const cached = JSON.parse(data) as CachedSelector;
      this.logger?.debug("Retrieved from Redis cache", { key, selector: cached.selector });
      return cached;
    } catch (error) {
      this.logger?.error("Redis get error", { key, error });
      return null;
    }
  }

  /**
   * Set a cached selector with TTL
   */
  async set(
    key: string,
    selector: string,
    properties?: ElementProperties
  ): Promise<string> {
    const redisKey = this.keyPrefix + key;
    const negativeKey = this.negativePrefix + key;
    const cacheKey = `${key}:${Date.now()}`;

    const cached: CachedSelector = {
      selector,
      properties: properties || {},
      cacheKey,
      timestamp: Date.now(),
    };

    try {
      // Remove from negative cache if it exists
      await this.redis.del(negativeKey);

      await this.redis.setex(redisKey, this.ttl, JSON.stringify(cached));
      this.logger?.debug("Stored in Redis cache", { key, selector, ttl: this.ttl });
      return cacheKey;
    } catch (error) {
      this.logger?.error("Redis set error", { key, error });
      throw error;
    }
  }

  /**
   * Validate a cached selector is still valid
   */
  async validate(page: Page, cached: CachedSelector): Promise<boolean> {
    try {
      // Special case for negative cache
      if (cached.selector === "NOT_FOUND") {
        // Check if TTL has expired for negative cache
        const age = Date.now() - (cached.timestamp || 0);
        const maxAge = 300000; // 5 minutes for negative cache
        return age < maxAge;
      }

      // Try to find the element
      const element = await page.$(cached.selector);
      if (!element) {
        this.logger?.debug("Cached selector no longer valid - element not found", {
          selector: cached.selector,
        });
        return false;
      }

      // Validate properties if provided
      if (cached.properties && Object.keys(cached.properties).length > 0) {
        const currentProps = await element.evaluate((el) => {
          const rect = el.getBoundingClientRect();
          return {
            tagName: el.tagName.toLowerCase(),
            isVisible: rect.width > 0 && rect.height > 0,
            textContent: el.textContent?.trim(),
            href: el.getAttribute("href"),
            value: (el as HTMLInputElement).value,
            placeholder: el.getAttribute("placeholder"),
            ariaLabel: el.getAttribute("aria-label"),
          };
        });

        // Check key properties match
        const props = cached.properties;
        if (props.tagName && currentProps.tagName !== props.tagName) {
          this.logger?.debug("Tag name mismatch", {
            expected: props.tagName,
            actual: currentProps.tagName,
          });
          return false;
        }

        if (props.isVisible !== undefined && currentProps.isVisible !== props.isVisible) {
          this.logger?.debug("Visibility mismatch", {
            expected: props.isVisible,
            actual: currentProps.isVisible,
          });
          return false;
        }

        // For text content, allow some flexibility (e.g., minor whitespace changes)
        if (props.textContent && currentProps.textContent) {
          const normalizedExpected = props.textContent.replace(/\s+/g, " ").trim();
          const normalizedActual = currentProps.textContent.replace(/\s+/g, " ").trim();
          if (normalizedExpected !== normalizedActual) {
            this.logger?.debug("Text content mismatch", {
              expected: normalizedExpected,
              actual: normalizedActual,
            });
            return false;
          }
        }
      }

      this.logger?.debug("Cached selector is valid", { selector: cached.selector });
      return true;
    } catch (error) {
      this.logger?.error("Validation error", { selector: cached.selector, error });
      return false;
    }
  }

  /**
   * Clear all cached selectors
   */
  async clear(): Promise<void> {
    try {
      const pattern = this.keyPrefix + "*";
      const negativePattern = this.negativePrefix + "*";
      const keys = await this.redis.keys(pattern);
      const negativeKeys = await this.redis.keys(negativePattern);
      const allKeys = [...keys, ...negativeKeys];

      if (allKeys.length > 0) {
        await this.redis.del(...allKeys);
        this.logger?.info("Cleared Redis element cache", {
          count: keys.length,
          negativeCount: negativeKeys.length
        });
      }
    } catch (error) {
      this.logger?.error("Redis clear error", { error });
      throw error;
    }
  }

  /**
   * Get all cached selectors (for debugging)
   */
  async getAll(): Promise<Map<string, CachedSelector>> {
    const result = new Map<string, CachedSelector>();

    try {
      const pattern = this.keyPrefix + "*";
      const keys = await this.redis.keys(pattern);

      for (const redisKey of keys) {
        const data = await this.redis.get(redisKey);
        if (data) {
          const key = redisKey.substring(this.keyPrefix.length);
          const cached = JSON.parse(data) as CachedSelector;
          result.set(key, cached);
        }
      }
    } catch (error) {
      this.logger?.error("Redis getAll error", { error });
    }

    return result;
  }

  /**
   * Remove a specific cached selector
   */
  async delete(key: string): Promise<boolean> {
    const redisKey = this.keyPrefix + key;

    try {
      const result = await this.redis.del(redisKey);
      this.logger?.debug("Deleted from Redis cache", { key, deleted: result > 0 });
      return result > 0;
    } catch (error) {
      this.logger?.error("Redis delete error", { key, error });
      return false;
    }
  }

  /**
   * Check if cache is available
   */
  async isAvailable(): Promise<boolean> {
    try {
      await this.redis.ping();
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Check if a key is in the negative cache
   */
  async isNotFound(key: string): Promise<boolean> {
    const redisKey = this.negativePrefix + key;

    try {
      const exists = await this.redis.exists(redisKey);
      return exists === 1;
    } catch (error) {
      this.logger?.error("Redis isNotFound error", { key, error });
      return false;
    }
  }

  /**
   * Add a key to the negative cache
   */
  async setNotFound(key: string): Promise<void> {
    const redisKey = this.negativePrefix + key;

    try {
      await this.redis.setex(redisKey, this.negativeTtl, "1");
      this.logger?.debug("Added to negative cache", { key, ttl: this.negativeTtl });
    } catch (error) {
      this.logger?.error("Redis setNotFound error", { key, error });
    }
  }

  /**
   * Get cache statistics
   */
  async stats(): Promise<{ size: number; keys: string[]; negativeSize: number; negativeKeys: string[] }> {
    try {
      const keys = await this.redis.keys(this.keyPrefix + "*");
      const negativeKeys = await this.redis.keys(this.negativePrefix + "*");

      return {
        size: keys.filter(k => !k.startsWith(this.negativePrefix)).length,
        keys: keys.filter(k => !k.startsWith(this.negativePrefix)).map(k => k.substring(this.keyPrefix.length)),
        negativeSize: negativeKeys.length,
        negativeKeys: negativeKeys.map(k => k.substring(this.negativePrefix.length)),
      };
    } catch (error) {
      this.logger?.error("Redis stats error", { error });
      return { size: 0, keys: [], negativeSize: 0, negativeKeys: [] };
    }
  }
}
