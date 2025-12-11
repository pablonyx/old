/**
 * Throttles events by key to prevent too many events of the same type
 * Uses leading-edge throttling: first call executes immediately, subsequent calls are throttled
 */
export class EventThrottler {
  private throttledKeys = new Map<string, {
    timer: NodeJS.Timeout;
    lastCallback?: () => void;
  }>();
  private throttleMs: number;

  constructor(throttleMs = 300) {
    this.throttleMs = throttleMs;
  }

  /**
   * Throttle an event by key
   * @param key Event key to throttle
   * @param callback Function to call
   */
  throttle(key: string, callback: () => void): void {
    const throttleInfo = this.throttledKeys.get(key);

    if (!throttleInfo) {
      // First call - execute immediately
      callback();

      // Special case: if throttleMs is 0, don't set up throttling
      if (this.throttleMs === 0) {
        return;
      }

      // Set up throttle period
      const timer = setTimeout(() => {
        const info = this.throttledKeys.get(key);
        if (info?.lastCallback) {
          // Execute the last callback that was throttled
          info.lastCallback();
        }
        this.throttledKeys.delete(key);
      }, this.throttleMs);

      this.throttledKeys.set(key, { timer });
    } else {
      // During throttle period - store the last callback
      throttleInfo.lastCallback = callback;
    }
  }

  /**
   * Check if a key is currently throttled
   * @param key Event key to check
   * @returns true if the key is currently in throttle period
   */
  isThrottled(key: string): boolean {
    return this.throttledKeys.has(key);
  }

  /**
   * Clear all timers
   */
  clear(): void {
    for (const { timer } of this.throttledKeys.values()) {
      clearTimeout(timer);
    }
    this.throttledKeys.clear();
  }
}
