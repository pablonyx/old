import { describe, it, expect, vi, beforeEach } from "vitest";
import { createElementCache } from "../../core/cacheFactory.js";
import { ElementCache } from "../../core/elementCache.js";
import { RedisElementCache } from "../../core/redis/redisElementCache.js";

// Mock ioredis
vi.mock("ioredis", () => {
  const Redis = vi.fn().mockImplementation((url) => {
    const mockRedis = {
      ping: vi.fn().mockResolvedValue("PONG"),
      get: vi.fn().mockResolvedValue(null),
      setex: vi.fn().mockResolvedValue("OK"),
      del: vi.fn().mockResolvedValue(1),
      keys: vi.fn().mockResolvedValue([]),
      on: vi.fn(),
      disconnect: vi.fn(),
    };

    // Simulate connection failure if URL contains "fail"
    if (url?.includes("fail")) {
      mockRedis.ping.mockRejectedValue(new Error("Connection refused"));
    }

    return mockRedis;
  });

  return { Redis };
});

describe("createElementCache", () => {
  const mockLogger = {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("should create Redis cache when Redis URL is provided and available", async () => {
    const cache = await createElementCache({
      redisUrl: "redis://localhost:6379",
      logger: mockLogger,
    });

    expect(cache).toBeInstanceOf(RedisElementCache);
    expect(mockLogger.info).toHaveBeenCalledWith(
      "Using Redis element cache",
      { url: "redis://localhost:6379" }
    );
  });

  it("should fall back to in-memory cache when Redis connection fails", async () => {
    const cache = await createElementCache({
      redisUrl: "redis://fail:6379",
      logger: mockLogger,
    });

    expect(cache).toBeInstanceOf(ElementCache);
    expect(mockLogger.warn).toHaveBeenCalledWith(
      "Failed to connect to Redis, falling back to in-memory cache",
      expect.objectContaining({ error: "Connection refused" })
    );
    expect(mockLogger.info).toHaveBeenCalledWith("Using in-memory element cache");
  });

  it("should create in-memory cache when no Redis URL is provided", async () => {
    const cache = await createElementCache({ logger: mockLogger });

    expect(cache).toBeInstanceOf(ElementCache);
    expect(mockLogger.info).toHaveBeenCalledWith("Using in-memory element cache");
    expect(mockLogger.warn).not.toHaveBeenCalled();
  });

  it("should pass configuration to Redis cache", async () => {
    const cache = await createElementCache({
      redisUrl: "redis://localhost:6379",
      keyPrefix: "custom:",
      ttl: 7200,
      logger: mockLogger,
    });

    expect(cache).toBeInstanceOf(RedisElementCache);
    // Configuration is passed through to RedisElementCache constructor
  });
});

describe("AsyncElementCacheWrapper", () => {
  it("should wrap ElementCache methods to be async", async () => {
    const cache = await createElementCache();

    // Test basic operations work with async interface
    const key = "test-key";
    const selector = "#test";
    const properties = { tagName: "div" };

    // These should all return promises
    const cacheKey = await cache.set(key, selector, properties);
    expect(cacheKey).toBeTruthy();

    const cached = await cache.get(key);
    expect(cached).toBeTruthy();
    expect(cached?.selector).toBe(selector);

    await cache.clear();
    const afterClear = await cache.get(key);
    expect(afterClear).toBeUndefined();
  });
});
