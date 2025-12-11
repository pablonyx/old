import { describe, it, expect, beforeEach } from "vitest";
import { ElementCache } from "../../core/elementCache.js";

describe("ElementCache", () => {
  let cache: ElementCache;

  beforeEach(() => {
    cache = new ElementCache();
  });

  describe("get/set", () => {
    it("should store and retrieve cached selectors", () => {
      const key = "https://example.com:submit button";
      const selector = "#submit-btn";
      const props = {
        tagName: "button",
        textContent: "Submit",
        isVisible: true,
      };

      const cacheKey = cache.set(key, selector, props);
      expect(cacheKey).toBe(key);

      const cached = cache.get(key);
      expect(cached).toBeDefined();
      expect(cached?.selector).toBe(selector);
      expect(cached?.elementProps).toEqual(props);
    });

    it("should return undefined for non-existent keys", () => {
      const cached = cache.get("non-existent");
      expect(cached).toBeUndefined();
    });

    it("should expire old entries", () => {
      const key = "test-key";
      const selector = ".test";
      const props = { tagName: "div" };

      // Set cache with old timestamp
      cache.set(key, selector, props);
      const cached = cache.get(key);
      if (cached) {
        // Manually set old timestamp
        cached.timestamp = Date.now() - 10 * 60 * 1000; // 10 minutes ago
      }

      // Should return undefined for expired entry
      const expired = cache.get(key);
      expect(expired).toBeUndefined();
    });
  });

  describe("clear", () => {
    it("should remove all entries", () => {
      cache.set("key1", "selector1", {});
      cache.set("key2", "selector2", {});

      cache.clear();

      expect(cache.get("key1")).toBeUndefined();
      expect(cache.get("key2")).toBeUndefined();
      expect(cache.stats().size).toBe(0);
    });
  });

  describe("prune", () => {
    it("should remove stale entries", () => {
      // Add fresh entry
      cache.set("fresh", ".fresh", {});

      // Add stale entry by manipulating the cache
      const staleKey = "stale";
      cache.set(staleKey, ".stale", {});
      const cached = cache.get(staleKey);
      if (cached) {
        cached.timestamp = Date.now() - 10 * 60 * 1000; // 10 minutes ago
      }

      cache.prune();

      expect(cache.get("fresh")).toBeDefined();
      expect(cache.get("stale")).toBeUndefined();
    });
  });

  describe("stats", () => {
    it("should return cache statistics", () => {
      cache.set("key1", "selector1", {});
      cache.set("key2", "selector2", {});
      cache.set("key3", "selector3", {});

      const stats = cache.stats();
      expect(stats.size).toBe(3);
      expect(stats.keys).toEqual(["key1", "key2", "key3"]);
    });
  });
});
