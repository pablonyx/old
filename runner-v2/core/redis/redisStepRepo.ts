import { Redis } from "ioredis";
import type { CommandPayload, RunResult } from "../protocol.js";
import type { StoredStep } from "../stepRepo.js";
import type { Logger } from "../context.js";

export interface RedisStepRepoConfig {
  redis: Redis;
  runId: string;
  keyPrefix?: string;
  ttl?: number; // Time to live in seconds
  logger?: Logger;
}

/**
 * Redis-backed implementation of StepRepo
 * Provides distributed storage with support for multiple runners
 */
export class RedisStepRepo {
  private readonly redis: Redis;
  private readonly runId: string;
  private readonly keyPrefix: string;
  private readonly ttl: number;
  private readonly logger?: Logger;
  private readonly stepsKey: string;
  private readonly indexKey: string;

  constructor(config: RedisStepRepoConfig) {
    this.redis = config.redis;
    this.runId = config.runId;
    this.keyPrefix = config.keyPrefix || "runner:steps:";
    this.ttl = config.ttl || 86400; // Default 24 hours
    if (config.logger) {
      this.logger = config.logger;
    }

    // Keys for this run
    this.stepsKey = `${this.keyPrefix}${this.runId}:steps`;
    this.indexKey = `${this.keyPrefix}${this.runId}:index`;
  }

  /**
   * Append a new step to the repository
   */
  async append(command: CommandPayload, result: RunResult, startTime: number): Promise<void> {
    const duration = Date.now() - startTime;
    const step: StoredStep = {
      command,
      result,
      timestamp: startTime,
      duration,
    };

    try {
      // Use Redis list to maintain order
      await this.redis.rpush(this.stepsKey, JSON.stringify(step));

      // Update TTL
      await this.redis.expire(this.stepsKey, this.ttl);

      // Index by verb and status for fast lookups
      await this.indexStep(step);

      this.logger?.debug("Step appended to Redis", {
        runId: this.runId,
        verb: command.verb,
        status: result.status,
      });
    } catch (error) {
      this.logger?.error("Failed to append step to Redis", { error, step });
      throw error;
    }
  }

  /**
   * Get all stored steps
   */
  async getAll(): Promise<StoredStep[]> {
    try {
      const items = await this.redis.lrange(this.stepsKey, 0, -1);
      return items.map(item => JSON.parse(item) as StoredStep);
    } catch (error) {
      this.logger?.error("Failed to get all steps from Redis", { error });
      return [];
    }
  }

  /**
   * Get a specific step by index
   */
  async getAt(index: number): Promise<StoredStep | null> {
    try {
      const item = await this.redis.lindex(this.stepsKey, index);
      return item ? JSON.parse(item) as StoredStep : null;
    } catch (error) {
      this.logger?.error("Failed to get step at index from Redis", { error, index });
      return null;
    }
  }

  /**
   * Replace a step at a specific index (for retry scenarios)
   */
  async replaceAt(index: number, step: StoredStep): Promise<void> {
    try {
      await this.redis.lset(this.stepsKey, index, JSON.stringify(step));
      await this.updateIndex(index, step);
    } catch (error) {
      this.logger?.error("Failed to replace step in Redis", { error, index });
      throw error;
    }
  }

  /**
   * Get the last N steps
   */
  async getLast(count: number): Promise<StoredStep[]> {
    try {
      const items = await this.redis.lrange(this.stepsKey, -count, -1);
      return items.map(item => JSON.parse(item) as StoredStep);
    } catch (error) {
      this.logger?.error("Failed to get last steps from Redis", { error, count });
      return [];
    }
  }

  /**
   * Find steps by verb
   */
  async findByVerb(verb: string): Promise<StoredStep[]> {
    try {
      const indexKey = `${this.indexKey}:verb:${verb}`;
      const indices = await this.redis.smembers(indexKey);

      if (indices.length === 0) return [];

      // Get steps at these indices
      const pipeline = this.redis.pipeline();
      indices.forEach(idx => pipeline.lindex(this.stepsKey, parseInt(idx)));
      const results = await pipeline.exec();

      return results
        ?.map(([err, item]) => err ? null : item ? JSON.parse(item as string) as StoredStep : null)
        .filter((step): step is StoredStep => step !== null) || [];
    } catch (error) {
      this.logger?.error("Failed to find steps by verb", { error, verb });
      return [];
    }
  }

  /**
   * Find steps by status
   */
  async findByStatus(status: "passed" | "error"): Promise<StoredStep[]> {
    try {
      const indexKey = `${this.indexKey}:status:${status}`;
      const indices = await this.redis.smembers(indexKey);

      if (indices.length === 0) return [];

      // Get steps at these indices
      const pipeline = this.redis.pipeline();
      indices.forEach(idx => pipeline.lindex(this.stepsKey, parseInt(idx)));
      const results = await pipeline.exec();

      return results
        ?.map(([err, item]) => err ? null : item ? JSON.parse(item as string) as StoredStep : null)
        .filter((step): step is StoredStep => step !== null) || [];
    } catch (error) {
      this.logger?.error("Failed to find steps by status", { error, status });
      return [];
    }
  }

  /**
   * Get steps within a time range
   */
  async findByTimeRange(startTime: number, endTime: number): Promise<StoredStep[]> {
    const allSteps = await this.getAll();
    return allSteps.filter(
      step => step.timestamp >= startTime && step.timestamp <= endTime
    );
  }

  /**
   * Clear all steps for this run
   */
  async clear(): Promise<void> {
    try {
      // Get all index keys
      const pattern = `${this.indexKey}:*`;
      const indexKeys = await this.redis.keys(pattern);

      // Delete all data
      const keysToDelete = [this.stepsKey, ...indexKeys];
      if (keysToDelete.length > 0) {
        await this.redis.del(...keysToDelete);
      }

      this.logger?.info("Cleared Redis step repo", { runId: this.runId });
    } catch (error) {
      this.logger?.error("Failed to clear Redis step repo", { error });
      throw error;
    }
  }

  /**
   * Get repository statistics
   */
  async stats(): Promise<{
    total: number;
    passed: number;
    failed: number;
    avgDuration: number;
    totalDuration: number;
  }> {
    const steps = await this.getAll();
    const passed = steps.filter(s => s.result.status === "passed").length;
    const failed = steps.filter(s => s.result.status === "error").length;
    const totalDuration = steps.reduce((sum, s) => sum + s.duration, 0);
    const avgDuration = steps.length > 0 ? totalDuration / steps.length : 0;

    return {
      total: steps.length,
      passed,
      failed,
      avgDuration,
      totalDuration,
    };
  }

  /**
   * Export steps for serialization
   */
  async toJSON(): Promise<StoredStep[]> {
    return this.getAll();
  }

  /**
   * Import steps from serialization
   */
  async fromJSON(steps: StoredStep[]): Promise<void> {
    await this.clear();

    for (const step of steps) {
      await this.redis.rpush(this.stepsKey, JSON.stringify(step));
    }

    // Rebuild indices
    for (let i = 0; i < steps.length; i++) {
      await this.indexStep(steps[i]!, i);
    }

    await this.redis.expire(this.stepsKey, this.ttl);
  }

  /**
   * Check if Redis is available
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
   * Index a step for fast lookups
   */
  private async indexStep(step: StoredStep, index?: number): Promise<void> {
    // Get the index if not provided
    if (index === undefined) {
      const length = await this.redis.llen(this.stepsKey);
      index = length - 1;
    }

    // Index by verb
    const verbKey = `${this.indexKey}:verb:${step.command.verb}`;
    await this.redis.sadd(verbKey, index.toString());
    await this.redis.expire(verbKey, this.ttl);

    // Index by status
    const statusKey = `${this.indexKey}:status:${step.result.status}`;
    await this.redis.sadd(statusKey, index.toString());
    await this.redis.expire(statusKey, this.ttl);
  }

  /**
   * Update index when replacing a step
   */
  private async updateIndex(index: number, newStep: StoredStep): Promise<void> {
    // Get the old step to remove from indices
    const oldStepData = await this.redis.lindex(this.stepsKey, index);
    if (oldStepData) {
      const oldStep = JSON.parse(oldStepData) as StoredStep;

      // Remove from old indices
      const oldVerbKey = `${this.indexKey}:verb:${oldStep.command.verb}`;
      const oldStatusKey = `${this.indexKey}:status:${oldStep.result.status}`;
      await this.redis.srem(oldVerbKey, index.toString());
      await this.redis.srem(oldStatusKey, index.toString());
    }

    // Add to new indices
    await this.indexStep(newStep, index);
  }

  /**
   * Dump all steps as a formatted string (for debugging)
   */
  async dump(): Promise<string> {
    const steps = await this.getAll();
    const stats = await this.stats();

    let output = `\n=== Run: ${this.runId} ===\n`;
    output += `Total Steps: ${stats.total} (Passed: ${stats.passed}, Failed: ${stats.failed})\n`;
    output += `Total Duration: ${stats.totalDuration}ms (Avg: ${Math.round(stats.avgDuration)}ms)\n`;
    output += `\n--- Steps ---\n`;

    steps.forEach((step, idx) => {
      output += `\n[${idx}] ${step.command.verb} (${step.result.status})\n`;
      output += `  Command: ${JSON.stringify(step.command.args)}\n`;
      if (step.result.error) {
        output += `  Error: ${step.result.error}\n`;
      }
      if (step.result.store && Object.keys(step.result.store).length > 0) {
        output += `  Store: ${JSON.stringify(step.result.store)}\n`;
      }
      output += `  Duration: ${step.duration}ms\n`;
    });

    return output;
  }
}
