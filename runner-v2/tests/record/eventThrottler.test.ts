import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { EventThrottler } from "../../record/eventThrottler.js";

describe("EventThrottler", () => {
  let throttler: EventThrottler;

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("basic throttling", () => {
    it("should execute callback immediately on first call", () => {
      throttler = new EventThrottler(100);
      const callback = vi.fn();

      throttler.throttle("scroll", callback);

      expect(callback).toHaveBeenCalledTimes(1);
    });

    it("should throttle rapid consecutive calls", () => {
      throttler = new EventThrottler(100);
      const callback = vi.fn();

      // First call executes immediately
      throttler.throttle("scroll", callback);
      expect(callback).toHaveBeenCalledTimes(1);

      // Rapid calls within throttle period are delayed
      throttler.throttle("scroll", callback);
      throttler.throttle("scroll", callback);
      throttler.throttle("scroll", callback);
      expect(callback).toHaveBeenCalledTimes(1);

      // Advance time past throttle period
      vi.advanceTimersByTime(100);
      expect(callback).toHaveBeenCalledTimes(2);
    });

    it("should handle different event types independently", () => {
      throttler = new EventThrottler(100);
      const scrollCallback = vi.fn();
      const hoverCallback = vi.fn();

      throttler.throttle("scroll", scrollCallback);
      throttler.throttle("hover", hoverCallback);

      expect(scrollCallback).toHaveBeenCalledTimes(1);
      expect(hoverCallback).toHaveBeenCalledTimes(1);

      // Each event type has its own throttle timing
      throttler.throttle("scroll", scrollCallback);
      throttler.throttle("hover", hoverCallback);

      expect(scrollCallback).toHaveBeenCalledTimes(1);
      expect(hoverCallback).toHaveBeenCalledTimes(1);
    });
  });

  describe("timing behavior", () => {
    it("should execute callback after throttle period ends", () => {
      throttler = new EventThrottler(200);
      const callback = vi.fn();

      // First call
      throttler.throttle("test", callback);
      expect(callback).toHaveBeenCalledTimes(1);

      // Call during throttle period
      vi.advanceTimersByTime(50);
      throttler.throttle("test", callback);
      expect(callback).toHaveBeenCalledTimes(1);

      // Should execute after remaining throttle time (150ms)
      vi.advanceTimersByTime(150);
      expect(callback).toHaveBeenCalledTimes(2);
    });

    it("should only execute the last throttled callback", () => {
      throttler = new EventThrottler(100);
      const callbacks = [vi.fn(), vi.fn(), vi.fn()];

      // First executes immediately
      throttler.throttle("test", callbacks[0]!);
      expect(callbacks[0]).toHaveBeenCalledTimes(1);

      // Multiple calls during throttle period
      vi.advanceTimersByTime(30);
      throttler.throttle("test", callbacks[1]!);

      vi.advanceTimersByTime(30);
      throttler.throttle("test", callbacks[2]!);

      // Only the last callback should execute
      vi.advanceTimersByTime(40);
      expect(callbacks[0]).toHaveBeenCalledTimes(1);
      expect(callbacks[1]).toHaveBeenCalledTimes(0);
      expect(callbacks[2]).toHaveBeenCalledTimes(1);
    });
  });

  describe("isThrottled", () => {
    it("should correctly report throttle status", () => {
      throttler = new EventThrottler(100);
      const callback = vi.fn();

      expect(throttler.isThrottled("test")).toBe(false);

      throttler.throttle("test", callback);
      expect(throttler.isThrottled("test")).toBe(true);

      vi.advanceTimersByTime(50);
      expect(throttler.isThrottled("test")).toBe(true);

      vi.advanceTimersByTime(50);
      expect(throttler.isThrottled("test")).toBe(false);
    });
  });

  describe("clear", () => {
    it("should cancel all pending callbacks", () => {
      throttler = new EventThrottler(100);
      const callback1 = vi.fn();
      const callback2 = vi.fn();

      // Set up throttled events
      throttler.throttle("event1", callback1);
      throttler.throttle("event2", callback2);

      // Schedule more callbacks
      throttler.throttle("event1", callback1);
      throttler.throttle("event2", callback2);

      // Clear all pending
      throttler.clear();

      // Advance time - no additional callbacks should fire
      vi.advanceTimersByTime(200);
      expect(callback1).toHaveBeenCalledTimes(1);
      expect(callback2).toHaveBeenCalledTimes(1);
    });

    it("should reset throttle state", () => {
      throttler = new EventThrottler(100);
      const callback = vi.fn();

      throttler.throttle("test", callback);
      expect(throttler.isThrottled("test")).toBe(true);

      throttler.clear();
      expect(throttler.isThrottled("test")).toBe(false);
    });
  });

  describe("edge cases", () => {
    it("should handle zero throttle time", () => {
      throttler = new EventThrottler(0);
      const callback = vi.fn();

      throttler.throttle("test", callback);
      throttler.throttle("test", callback);
      throttler.throttle("test", callback);

      // All calls should execute immediately with 0ms throttle
      expect(callback).toHaveBeenCalledTimes(3);
    });

    it("should handle very long throttle periods", () => {
      throttler = new EventThrottler(10000); // 10 seconds
      const callback = vi.fn();

      throttler.throttle("test", callback);
      expect(callback).toHaveBeenCalledTimes(1);

      // Multiple calls during long period
      for (let i = 0; i < 5; i++) {
        vi.advanceTimersByTime(1000);
        throttler.throttle("test", callback);
      }
      expect(callback).toHaveBeenCalledTimes(1);

      // Finally advance past throttle period
      vi.advanceTimersByTime(5000);
      expect(callback).toHaveBeenCalledTimes(2);
    });
  });
});
