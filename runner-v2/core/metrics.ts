import type { RunResult } from "./protocol.js";
import type { ObserveEvent, LogEvent } from "./protocol.js";

export interface MetricEvent {
  ts: number;
  event: "metric";
  name: string;
  value: number;
  labels: Record<string, string> | undefined;
}

/**
 * Metrics collector for Runner v2
 * Logs metrics in NDJSON format to the observe stream
 */
export class Metrics {
  private onMetric: ((event: ObserveEvent) => void) | null = null;

  /**
   * Set the callback for emitting metric events
   */
  setMetricCallback(callback: (event: ObserveEvent) => void): void {
    this.onMetric = callback;
  }

  /**
   * Increment a counter for verb execution
   */
  incrementVerb(verb: string, status: "passed" | "failed" | "error" | "skipped"): void {
    this.emitMetric(`verb_execution_total`, 1, {
      verb,
      status,
    });
  }

  /**
   * Record step duration
   */
  recordStepDuration(verb: string, durationMs: number): void {
    this.emitMetric(`step_duration_milliseconds`, durationMs, {
      verb,
    });
  }

  /**
   * Record cache hit/miss
   */
  recordCacheAccess(hit: boolean): void {
    this.emitMetric(`element_cache_access_total`, 1, {
      result: hit ? "hit" : "miss",
    });
  }

  /**
   * Record negative cache hit
   */
  recordNegativeCacheHit(): void {
    this.emitMetric(`element_cache_negative_hit_total`, 1);
  }

  /**
   * Record WebSocket message count
   */
  incrementWebSocketMessage(direction: "sent" | "received", channel: "control" | "observe"): void {
    this.emitMetric(`websocket_messages_total`, 1, {
      direction,
      channel,
    });
  }

  /**
   * Record browser crash/recovery/reuse
   */
  recordBrowserEvent(event: "crash" | "recovery" | "reuse"): void {
    this.emitMetric(`browser_events_total`, 1, {
      event,
    });
  }

  /**
   * Record frame streaming FPS
   */
  recordFrameRate(fps: number): void {
    this.emitMetric(`frame_stream_fps`, fps);
  }

  /**
   * Record variable store size
   */
  recordVariableStoreSize(size: number): void {
    this.emitMetric(`variable_store_size`, size);
  }

  /**
   * Record tab count
   */
  recordTabCount(count: number): void {
    this.emitMetric(`browser_tabs_active`, count);
  }

  /**
   * Emit a metric event to the observe stream
   */
  private emitMetric(name: string, value: number, labels?: Record<string, string>): void {
    if (!this.onMetric) {
      return;
    }

    const metric: MetricEvent = {
      ts: Date.now(),
      event: "metric",
      name,
      value,
      labels,
    };

    // Convert to LogEvent for observe stream
    const logEvent: LogEvent = {
      event: "log",
      level: "info",
      message: JSON.stringify(metric),
      timestamp: metric.ts,
      source: "metrics",
    };

    this.onMetric(logEvent);
  }

  /**
   * Parse metrics from a RunResult
   */
  recordFromResult(verb: string, result: RunResult, duration: number): void {
    // Record verb execution
    this.incrementVerb(verb, result.status);

    // Record duration
    this.recordStepDuration(verb, duration);

    // Record cache hit if applicable
    if (result.cacheKey) {
      this.recordCacheAccess(true);
    }
  }

  /**
   * Record retry attempt
   */
  recordRetryAttempt(stepId: string, attempt: number, success: boolean): void {
    this.emitMetric("step_retry_total", 1, {
      step_id: stepId,
      attempt: String(attempt),
      result: success ? "success" : "failure",
    });
  }
}

// Global metrics instance
export const metrics = new Metrics();
