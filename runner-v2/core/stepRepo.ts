import type { CommandPayload, RunResult } from "./protocol.js";

export interface StoredStep {
  command: CommandPayload;
  result: RunResult;
  timestamp: number;
  duration: number;
  tabId?: number;
}

/**
 * In-memory repository for executed steps
 * Enables timeline reconstruction and replay functionality
 */
export class StepRepo {
  private steps: StoredStep[] = [];

  /**
   * Append a new step to the repository
   */
  append(command: CommandPayload, result: RunResult, startTime: number): void {
    const duration = Date.now() - startTime;
    this.steps.push({
      command,
      result,
      timestamp: startTime,
      duration,
      tabId: command.targetTab,
    });
  }

  /**
   * Get all stored steps
   */
  getAll(): StoredStep[] {
    return [...this.steps];
  }

  /**
   * Get a specific step by index
   */
  getAt(index: number): StoredStep | undefined {
    return this.steps[index];
  }

  /**
   * Replace a step at a specific index (for retry scenarios)
   */
  replaceAt(index: number, step: StoredStep): void {
    if (index >= 0 && index < this.steps.length) {
      this.steps[index] = step;
    }
  }

  /**
   * Get the last N steps
   */
  getLast(count: number): StoredStep[] {
    return this.steps.slice(-count);
  }

  /**
   * Find steps by verb
   */
  findByVerb(verb: string): StoredStep[] {
    return this.steps.filter((step) => step.command.verb === verb);
  }

  /**
   * Find steps by status
   */
  findByStatus(status: "passed" | "error"): StoredStep[] {
    return this.steps.filter((step) => step.result.status === status);
  }

  /**
   * Get steps within a time range
   */
  findByTimeRange(startTime: number, endTime: number): StoredStep[] {
    return this.steps.filter(
      (step) => step.timestamp >= startTime && step.timestamp <= endTime,
    );
  }

  /**
   * Clear all steps
   */
  clear(): void {
    this.steps = [];
  }

  /**
   * Get repository statistics
   */
  stats(): {
    total: number;
    passed: number;
    failed: number;
    avgDuration: number;
    totalDuration: number;
  } {
    const passed = this.steps.filter((s) => s.result.status === "passed").length;
    const failed = this.steps.filter((s) => s.result.status === "error").length;
    const totalDuration = this.steps.reduce((sum, s) => sum + s.duration, 0);
    const avgDuration = this.steps.length > 0 ? totalDuration / this.steps.length : 0;

    return {
      total: this.steps.length,
      passed,
      failed,
      avgDuration,
      totalDuration,
    };
  }

  /**
   * Export steps for serialization
   */
  toJSON(): StoredStep[] {
    return this.getAll();
  }

  /**
   * Import steps from serialization
   */
  fromJSON(steps: StoredStep[]): void {
    this.steps = steps;
  }
}
