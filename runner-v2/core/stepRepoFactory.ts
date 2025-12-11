import { Redis } from "ioredis";
import { StepRepo } from "./stepRepo.js";
import { RedisStepRepo } from "./redis/redisStepRepo.js";
import type { Logger } from "./context.js";
import type { CommandPayload, RunResult } from "./protocol.js";
import type { StoredStep } from "./stepRepo.js";

export interface StepRepoConfig {
  redisUrl?: string;
  runId: string;
  keyPrefix?: string;
  ttl?: number;
  logger?: Logger;
}

/**
 * Unified step repository interface
 */
export interface IStepRepo {
  append(command: CommandPayload, result: RunResult, startTime: number): void | Promise<void>;
  getAll(): StoredStep[] | Promise<StoredStep[]>;
  getAt(index: number): StoredStep | undefined | null | Promise<StoredStep | null>;
  replaceAt(index: number, step: StoredStep): void | Promise<void>;
  getLast(count: number): StoredStep[] | Promise<StoredStep[]>;
  findByVerb(verb: string): StoredStep[] | Promise<StoredStep[]>;
  findByStatus(status: "passed" | "error"): StoredStep[] | Promise<StoredStep[]>;
  findByTimeRange(startTime: number, endTime: number): StoredStep[] | Promise<StoredStep[]>;
  clear(): void | Promise<void>;
  stats(): any | Promise<any>;
  toJSON(): StoredStep[] | Promise<StoredStep[]>;
  fromJSON(steps: StoredStep[]): void | Promise<void>;
}

/**
 * Create a step repository with Redis if available, fallback to in-memory
 */
export async function createStepRepo(config: StepRepoConfig): Promise<IStepRepo> {
  const { redisUrl, runId, keyPrefix, ttl, logger } = config;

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

      logger?.info("Using Redis step repository", { url: redisUrl, runId });

      const repoConfig: any = {
        redis,
        runId,
        keyPrefix: keyPrefix || "step:",
        ttl: ttl || 86400,
      };

      if (logger) {
        repoConfig.logger = logger;
      }

      return new RedisStepRepo(repoConfig);
    } catch (error) {
      logger?.warn("Failed to connect to Redis for step repo, falling back to in-memory", {
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  // Fallback to in-memory repository
  logger?.info("Using in-memory step repository", { runId });
  return new AsyncStepRepoWrapper(new StepRepo());
}

/**
 * Wrapper to make in-memory StepRepo async-compatible
 */
export class AsyncStepRepoWrapper implements IStepRepo {
  constructor(private repo: StepRepo) {}

  async append(command: CommandPayload, result: RunResult, startTime: number): Promise<void> {
    this.repo.append(command, result, startTime);
  }

  async getAll(): Promise<StoredStep[]> {
    return this.repo.getAll();
  }

  async getAt(index: number): Promise<StoredStep | null> {
    return this.repo.getAt(index) || null;
  }

  async replaceAt(index: number, step: StoredStep): Promise<void> {
    this.repo.replaceAt(index, step);
  }

  async getLast(count: number): Promise<StoredStep[]> {
    return this.repo.getLast(count);
  }

  async findByVerb(verb: string): Promise<StoredStep[]> {
    return this.repo.findByVerb(verb);
  }

  async findByStatus(status: "passed" | "error"): Promise<StoredStep[]> {
    return this.repo.findByStatus(status);
  }

  async findByTimeRange(startTime: number, endTime: number): Promise<StoredStep[]> {
    return this.repo.findByTimeRange(startTime, endTime);
  }

  async clear(): Promise<void> {
    this.repo.clear();
  }

  async stats(): Promise<any> {
    return this.repo.stats();
  }

  async toJSON(): Promise<StoredStep[]> {
    return this.repo.toJSON();
  }

  async fromJSON(steps: StoredStep[]): Promise<void> {
    this.repo.fromJSON(steps);
  }
}
