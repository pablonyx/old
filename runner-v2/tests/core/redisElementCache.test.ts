import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
const IORedisMock = require("ioredis-mock");
import { JSDOM } from "jsdom";
import { RedisElementCache } from "../../core/redis/redisElementCache.js";
import type { CachedSelector } from "../../core/elementCache.js";

// Mock Playwright page
const createMockPage = (html: string) => {
  const dom = new JSDOM(html);
  const document = dom.window.document;

  return {
    $: async (selector: string) => {
      const element = document.querySelector(selector);
      if (!element) return null;

      return {
        isVisible: async () => {
          const el = element as HTMLElement;
          const rect = {
            width: parseFloat(el.style.width || "100"),
            height: parseFloat(el.style.height || "50"),
          };
          return rect.width > 0 && rect.height > 0 && el.style.display !== "none";
        },
        textContent: async () => element.textContent,
        getAttribute: async (attr: string) => element.getAttribute(attr),
        inputValue: async () => (element as HTMLInputElement).value,
        evaluate: async (fn: (el: Element) => any) => {
          // Set up a basic browser-like environment for evaluation
          const result = fn(element);
          // Handle the specific case for visibility check
          if (result && typeof result === "object" && "isVisible" in result) {
            const el = element as HTMLElement;
            const rect = {
              width: parseFloat(el.style.width || "100"),
              height: parseFloat(el.style.height || "50"),
            };
            result.isVisible = rect.width > 0 && rect.height > 0;
          }
          return result;
        },
      };
    },
  };
};

describe("RedisElementCache", () => {
  let redis: any;
  let cache: RedisElementCache;
  const mockLogger = {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  };

  beforeEach(() => {
    redis = new IORedisMock();
    cache = new RedisElementCache({
      redis: redis as any,
      keyPrefix: "test:",
      ttl: 60,
      logger: mockLogger,
    });
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await redis.flushall();
    redis.disconnect();
  });

  describe("get/set operations", () => {
    it("should store and retrieve cached selectors", async () => {
      const key = "page1:button";
      const selector = "#submit-btn";
      const properties = {
        tagName: "button",
        textContent: "Submit",
        isVisible: true,
      };

      const cacheKey = await cache.set(key, selector, properties);
      expect(cacheKey).toMatch(/^page1:button:\d+$/);

      const cached = await cache.get(key);
      expect(cached).toBeTruthy();
      expect(cached?.selector).toBe(selector);
      expect(cached?.properties).toEqual(properties);
      expect(cached?.timestamp).toBeDefined();
    });

    it("should return null for non-existent keys", async () => {
      const cached = await cache.get("non-existent");
      expect(cached).toBeNull();
    });

    it("should handle Redis errors gracefully", async () => {
      // Mock Redis error
      vi.spyOn(redis, "get").mockRejectedValueOnce(new Error("Redis connection error"));

      const cached = await cache.get("test-key");
      expect(cached).toBeNull();
      expect(mockLogger.error).toHaveBeenCalledWith(
        "Redis get error",
        expect.objectContaining({ key: "test-key" })
      );
    });

    it("should set TTL on stored values", async () => {
      const key = "ttl-test";
      await cache.set(key, "#test", {});

      const ttl = await redis.ttl("test:" + key);
      expect(ttl).toBeGreaterThan(0);
      expect(ttl).toBeLessThanOrEqual(60);
    });
  });

  describe("validate", () => {
    it("should validate cached selectors", async () => {
      const html = `
        <button id="submit-btn" style="width: 100px; height: 50px">Submit</button>
      `;
      const page = createMockPage(html);

      const cached: CachedSelector = {
        selector: "#submit-btn",
        properties: {
          tagName: "button",
          textContent: "Submit",
          isVisible: true,
        },
        timestamp: Date.now(),
      };

      const isValid = await cache.validate(page as any, cached);
      expect(isValid).toBe(true);
    });

    it("should invalidate when element is missing", async () => {
      const html = `<div>Empty</div>`;
      const page = createMockPage(html);

      const cached: CachedSelector = {
        selector: "#missing",
        properties: {},
        timestamp: Date.now(),
      };

      const isValid = await cache.validate(page as any, cached);
      expect(isValid).toBe(false);
    });

    it("should invalidate when properties don't match", async () => {
      const html = `
        <button id="submit-btn">Different Text</button>
      `;
      const page = createMockPage(html);

      const cached: CachedSelector = {
        selector: "#submit-btn",
        properties: {
          textContent: "Submit",
        },
        timestamp: Date.now(),
      };

      const isValid = await cache.validate(page as any, cached);
      expect(isValid).toBe(false);
    });

    it("should handle negative cache (NOT_FOUND)", async () => {
      const cached: CachedSelector = {
        selector: "NOT_FOUND",
        properties: {},
        timestamp: Date.now() - 60000, // 1 minute ago
      };

      const isValid = await cache.validate({} as any, cached);
      expect(isValid).toBe(true); // Still within 5 minute window

      // Test expired negative cache
      cached.timestamp = Date.now() - 360000; // 6 minutes ago
      const isExpired = await cache.validate({} as any, cached);
      expect(isExpired).toBe(false);
    });
  });

  describe("cache management", () => {
    it("should clear all cached entries", async () => {
      await cache.set("key1", "#btn1", {});
      await cache.set("key2", "#btn2", {});
      await cache.set("key3", "#btn3", {});

      await cache.clear();

      const cached1 = await cache.get("key1");
      const cached2 = await cache.get("key2");
      const cached3 = await cache.get("key3");

      expect(cached1).toBeNull();
      expect(cached2).toBeNull();
      expect(cached3).toBeNull();
    });

    it("should delete specific entries", async () => {
      await cache.set("key1", "#btn1", {});
      await cache.set("key2", "#btn2", {});

      const deleted = await cache.delete("key1");
      expect(deleted).toBe(true);

      const cached1 = await cache.get("key1");
      const cached2 = await cache.get("key2");

      expect(cached1).toBeNull();
      expect(cached2).toBeTruthy();
    });

    it("should get all cached entries", async () => {
      await cache.set("key1", "#btn1", { tagName: "button" });
      await cache.set("key2", "#btn2", { tagName: "input" });

      const all = await cache.getAll();
      expect(all.size).toBe(2);
      expect(all.has("key1")).toBe(true);
      expect(all.has("key2")).toBe(true);
      expect(all.get("key1")?.selector).toBe("#btn1");
      expect(all.get("key2")?.selector).toBe("#btn2");
    });
  });

  describe("availability check", () => {
    it("should check if Redis is available", async () => {
      const isAvailable = await cache.isAvailable();
      expect(isAvailable).toBe(true);
    });

    it("should return false when Redis is down", async () => {
      vi.spyOn(redis, "ping").mockRejectedValueOnce(new Error("Connection refused"));

      const isAvailable = await cache.isAvailable();
      expect(isAvailable).toBe(false);
    });
  });
});
