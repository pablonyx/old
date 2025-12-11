import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
const IORedisMock = require("ioredis-mock");
import { RedisStepRepo } from "../../core/redis/redisStepRepo.js";
import type { CommandPayload, RunResult } from "../../core/protocol.js";
import type { StoredStep } from "../../core/stepRepo.js";

describe("RedisStepRepo", () => {
  let redis: any;
  let repo: RedisStepRepo;
  const runId = "test-run-123";
  const mockLogger = {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  };

  beforeEach(() => {
    redis = new IORedisMock();
    repo = new RedisStepRepo({
      redis,
      runId,
      keyPrefix: "test:",
      ttl: 3600,
      logger: mockLogger,
    });
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await redis.flushall();
    redis.disconnect();
  });

  describe("append and retrieval", () => {
    it("should append and retrieve steps", async () => {
      const command: CommandPayload = {
        id: "cmd-1",
        verb: "CLICK",
        args: { selector: "#button" },
        targetTab: 0,
      };
      const result: RunResult = {
        id: "cmd-1",
        verb: "CLICK",
        status: "passed",
      };
      const startTime = Date.now();

      await repo.append(command, result, startTime);

      const steps = await repo.getAll();
      expect(steps).toHaveLength(1);
      expect(steps[0]?.command).toEqual(command);
      expect(steps[0]?.result).toEqual(result);
      expect(steps[0]?.timestamp).toBe(startTime);
    });

    it("should get step by index", async () => {
      const commands = [
        { id: "cmd-1", verb: "GOTO", args: { url: "http://example.com" }, targetTab: 0 },
        { id: "cmd-2", verb: "CLICK", args: { selector: "#button" }, targetTab: 0 },
        { id: "cmd-3", verb: "TYPE", args: { selector: "#input", text: "test" }, targetTab: 0 },
      ];

      for (const cmd of commands) {
        await repo.append(cmd, { id: cmd.id, verb: cmd.verb, status: "passed" }, Date.now());
      }

      const step1 = await repo.getAt(0);
      expect(step1?.command.verb).toBe("GOTO");

      const step2 = await repo.getAt(1);
      expect(step2?.command.verb).toBe("CLICK");

      const step3 = await repo.getAt(2);
      expect(step3?.command.verb).toBe("TYPE");

      const stepNotFound = await repo.getAt(5);
      expect(stepNotFound).toBeNull();
    });

    it("should get last N steps", async () => {
      for (let i = 0; i < 10; i++) {
        await repo.append(
          { id: `cmd-${i}`, verb: "TEST", args: {}, targetTab: 0 },
          { id: `cmd-${i}`, verb: "TEST", status: "passed" },
          Date.now()
        );
      }

      const last3 = await repo.getLast(3);
      expect(last3).toHaveLength(3);
      expect(last3[0]?.command.id).toBe("cmd-7");
      expect(last3[1]?.command.id).toBe("cmd-8");
      expect(last3[2]?.command.id).toBe("cmd-9");
    });
  });

  describe("replacement", () => {
    it("should replace step at index", async () => {
      const originalCommand: CommandPayload = {
        id: "cmd-1",
        verb: "CLICK",
        args: { selector: "#button" },
        targetTab: 0,
      };
      const originalResult: RunResult = {
        id: "cmd-1",
        verb: "CLICK",
        status: "error",
        error: "Element not found",
      };

      await repo.append(originalCommand, originalResult, Date.now());

      const retryStep: StoredStep = {
        command: originalCommand,
        result: {
          id: "cmd-1",
          verb: "CLICK",
          status: "passed",
        },
        timestamp: Date.now(),
        duration: 100,
      };

      await repo.replaceAt(0, retryStep);

      const step = await repo.getAt(0);
      expect(step?.result.status).toBe("passed");
      expect(step?.result.error).toBeUndefined();
    });
  });

  describe("search operations", () => {
    beforeEach(async () => {
      // Add test data
      await repo.append(
        { id: "cmd-1", verb: "GOTO", args: { url: "http://example.com" }, targetTab: 0 },
        { id: "cmd-1", verb: "GOTO", status: "passed" },
        Date.now() - 5000
      );
      await repo.append(
        { id: "cmd-2", verb: "CLICK", args: { selector: "#button" }, targetTab: 0 },
        { id: "cmd-2", verb: "CLICK", status: "passed" },
        Date.now() - 4000
      );
      await repo.append(
        { id: "cmd-3", verb: "TYPE", args: {}, targetTab: 0 },
        { id: "cmd-3", verb: "TYPE", status: "error", error: "Failed" },
        Date.now() - 3000
      );
      await repo.append(
        { id: "cmd-4", verb: "CLICK", args: {}, targetTab: 0 },
        { id: "cmd-4", verb: "CLICK", status: "passed" },
        Date.now() - 2000
      );
    });

    it("should find steps by verb", async () => {
      const clickSteps = await repo.findByVerb("CLICK");
      expect(clickSteps).toHaveLength(2);
      expect(clickSteps.every(s => s.command.verb === "CLICK")).toBe(true);

      const gotoSteps = await repo.findByVerb("GOTO");
      expect(gotoSteps).toHaveLength(1);
      expect(gotoSteps[0]?.command.id).toBe("cmd-1");
    });

    it("should find steps by status", async () => {
      const passedSteps = await repo.findByStatus("passed");
      expect(passedSteps).toHaveLength(3);
      expect(passedSteps.every(s => s.result.status === "passed")).toBe(true);

      const errorSteps = await repo.findByStatus("error");
      expect(errorSteps).toHaveLength(1);
      expect(errorSteps[0]?.command.id).toBe("cmd-3");
    });

    it("should find steps by time range", async () => {
      const now = Date.now();
      const steps = await repo.findByTimeRange(now - 4500, now - 2500);
      expect(steps).toHaveLength(2);
      expect(steps[0]?.command.id).toBe("cmd-2");
      expect(steps[1]?.command.id).toBe("cmd-3");
    });
  });

  describe("statistics", () => {
    it("should calculate repository statistics", async () => {
      await repo.append(
        { id: "cmd-1", verb: "CLICK", args: {}, targetTab: 0 },
        { id: "cmd-1", verb: "CLICK", status: "passed" },
        Date.now() - 200
      );
      await repo.append(
        { id: "cmd-2", verb: "TYPE", args: {}, targetTab: 0 },
        { id: "cmd-2", verb: "TYPE", status: "error", error: "Failed" },
        Date.now() - 150
      );
      await repo.append(
        { id: "cmd-3", verb: "WAIT", args: {}, targetTab: 0 },
        { id: "cmd-3", verb: "WAIT", status: "passed" },
        Date.now() - 50
      );

      const stats = await repo.stats();
      expect(stats.total).toBe(3);
      expect(stats.passed).toBe(2);
      expect(stats.failed).toBe(1);
      expect(stats.totalDuration).toBeGreaterThan(0);
      expect(stats.avgDuration).toBeGreaterThan(0);
    });
  });

  describe("import/export", () => {
    it("should export and import steps", async () => {
      const steps: StoredStep[] = [
        {
          command: { id: "cmd-1", verb: "GOTO", args: { url: "http://example.com" }, targetTab: 0 },
          result: { id: "cmd-1", verb: "GOTO", status: "passed" },
          timestamp: Date.now() - 1000,
          duration: 100,
        },
        {
          command: { id: "cmd-2", verb: "CLICK", args: { selector: "#button" }, targetTab: 0 },
          result: { id: "cmd-2", verb: "CLICK", status: "passed" },
          timestamp: Date.now() - 500,
          duration: 50,
        },
      ];

      await repo.fromJSON(steps);
      const exported = await repo.toJSON();

      expect(exported).toHaveLength(2);
      expect(exported[0]).toEqual(steps[0]);
      expect(exported[1]).toEqual(steps[1]);

      // Verify indices were rebuilt
      const clickSteps = await repo.findByVerb("CLICK");
      expect(clickSteps).toHaveLength(1);
    });
  });

  describe("clear operation", () => {
    it("should clear all data including indices", async () => {
      // Add some data
      await repo.append(
        { id: "cmd-1", verb: "CLICK", args: {}, targetTab: 0 },
        { id: "cmd-1", verb: "CLICK", status: "passed" },
        Date.now()
      );
      await repo.append(
        { id: "cmd-2", verb: "TYPE", args: {}, targetTab: 0 },
        { id: "cmd-2", verb: "TYPE", status: "error", error: "Failed" },
        Date.now()
      );

      await repo.clear();

      const allSteps = await repo.getAll();
      expect(allSteps).toHaveLength(0);

      // Verify indices are also cleared
      const keys = await redis.keys("test:*");
      expect(keys).toHaveLength(0);
    });
  });

  describe("dump operation", () => {
    it("should produce formatted dump output", async () => {
      await repo.append(
        { id: "cmd-1", verb: "GOTO", args: { url: "http://example.com" }, targetTab: 0 },
        { id: "cmd-1", verb: "GOTO", status: "passed" },
        Date.now() - 100
      );
      await repo.append(
        { id: "cmd-2", verb: "CLICK", args: { selector: "#button" }, targetTab: 0 },
        { id: "cmd-2", verb: "CLICK", status: "error", error: "Not found" },
        Date.now() - 50
      );

      const dump = await repo.dump();

      expect(dump).toContain("Run: test-run-123");
      expect(dump).toContain("Total Steps: 2");
      expect(dump).toContain("Passed: 1");
      expect(dump).toContain("Failed: 1");
      expect(dump).toContain("GOTO (passed)");
      expect(dump).toContain("CLICK (error)");
      expect(dump).toContain("Not found");
    });
  });

  describe("availability check", () => {
    it("should check if Redis is available", async () => {
      const isAvailable = await repo.isAvailable();
      expect(isAvailable).toBe(true);
    });

    it("should return false when Redis is down", async () => {
      vi.spyOn(redis, "ping").mockRejectedValueOnce(new Error("Connection refused"));

      const isAvailable = await repo.isAvailable();
      expect(isAvailable).toBe(false);
    });
  });
});
