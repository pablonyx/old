import { Redis } from "ioredis";
import { ElementCache } from "./elementCache.js";
import { RedisElementCache } from "./redis/redisElementCache.js";
import type { Logger } from "./context.js";
import type { Page } from "playwright";
import type { CachedSelector, ElementProperties } from "./elementCache.js";

export interface CacheConfig {
  redisUrl?: string;
  keyPrefix?: string;
  ttl?: number;
  logger?: Logger;
}

/**
 * Unified cache interface that both implementations follow
 */
export interface IElementCache {
  get(key: string): CachedSelector | null | Promise<CachedSelector | null>;
  set(key: string, selector: string, properties?: ElementProperties): string | Promise<string>;
  validate(page: Page, cached: CachedSelector): boolean | Promise<boolean>;
  clear(): void | Promise<void>;
  isNotFound?(key: string): boolean | Promise<boolean>;
  setNotFound?(key: string): void | Promise<void>;
  stats?(): any | Promise<any>;
}

/**
 * Create an element cache with Redis if available, fallback to in-memory
 */
export async function createElementCache(config: CacheConfig = {}): Promise<IElementCache> {
  const { redisUrl, keyPrefix, ttl, logger } = config;

  // Try Redis if URL provided
  if (redisUrl) {
    try {
      const redis = new Redis(redisUrl, {
        maxRetriesPerRequest: 3,
        retryStrategy: (times: number) => {
          if (times > 3) return null;
          return Math.min(times * 100, 3000);
        },
        enableOfflineQueue: false,
      });

      // Test connection
      await redis.ping();

      logger?.info("Using Redis element cache", { url: redisUrl });

      const cacheConfig: any = {
        redis,
        keyPrefix: keyPrefix || "element:",
        ttl: ttl || 3600,
      };

      if (logger) {
        cacheConfig.logger = logger;
      }

      return new RedisElementCache(cacheConfig);
    } catch (error) {
      logger?.warn("Failed to connect to Redis, falling back to in-memory cache", {
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  // Fallback to in-memory cache
  logger?.info("Using in-memory element cache");
  return new AsyncElementCacheWrapper(new ElementCache());
}

/**
 * Wrapper to make in-memory cache async-compatible
 */
export class AsyncElementCacheWrapper implements IElementCache {
  constructor(private cache: ElementCache) {}

  async get(key: string): Promise<CachedSelector | null> {
    return this.cache.get(key) ?? null;
  }

  async set(key: string, selector: string, properties?: ElementProperties): Promise<string> {
    return this.cache.set(key, selector, properties);
  }

  async validate(page: Page, cached: CachedSelector): Promise<boolean> {
    return this.cache.validate(page, cached);
  }

  async clear(): Promise<void> {
    this.cache.clear();
  }
}
