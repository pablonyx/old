import { describe, it, expect } from "vitest";
import {
  CommandPayloadSchema,
  RunResultSchema,
  FrameEventSchema,
  ObserveEventSchema,
} from "../../core/protocol.js";

describe("Protocol schemas", () => {
  describe("CommandPayloadSchema", () => {
    it("should validate valid command payload", () => {
      const valid = {
        id: "cmd-123",
        verb: "CLICK",
        args: {
          selector: "#button",
          force: true,
        },
        meta: {
          userVisibleTitle: "Click submit button",
          compiledFrom: "step-456",
        },
      };

      const result = CommandPayloadSchema.safeParse(valid);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data).toEqual({
          ...valid,
          targetTab: 0, // Schema adds default targetTab
        });
      }
    });

    it("should require id and verb", () => {
      const invalid = {
        args: {},
      };

      const result = CommandPayloadSchema.safeParse(invalid);
      expect(result.success).toBe(false);
    });

    it("should allow args to be empty object", () => {
      const valid = {
        id: "cmd-123",
        verb: "SCREENSHOT",
        args: {},
      };

      const result = CommandPayloadSchema.safeParse(valid);
      expect(result.success).toBe(true);
    });

    it("should allow meta to be optional", () => {
      const valid = {
        id: "cmd-123",
        verb: "CLICK",
        args: { selector: "#button" },
      };

      const result = CommandPayloadSchema.safeParse(valid);
      expect(result.success).toBe(true);
    });
  });

  describe("RunResultSchema", () => {
    it("should validate successful result", () => {
      const valid = {
        id: "cmd-123",
        verb: "CLICK",
        status: "passed",
        cacheKey: "cache-456",
      };

      const result = RunResultSchema.safeParse(valid);
      expect(result.success).toBe(true);
    });

    it("should validate error result", () => {
      const valid = {
        id: "cmd-123",
        verb: "CLICK",
        status: "error",
        error: "Element not found",
      };

      const result = RunResultSchema.safeParse(valid);
      expect(result.success).toBe(true);
    });

    it("should validate result with store", () => {
      const valid = {
        id: "cmd-123",
        verb: "STORE",
        status: "passed",
        store: {
          variableName: "USER_ID",
          value: "12345",
        },
      };

      const result = RunResultSchema.safeParse(valid);
      expect(result.success).toBe(true);
    });

    it("should reject invalid status", () => {
      const invalid = {
        id: "cmd-123",
        verb: "CLICK",
        status: "unknown",
      };

      const result = RunResultSchema.safeParse(invalid);
      expect(result.success).toBe(false);
    });
  });

  describe("ObserveEventSchema", () => {
    it("should validate frame event", () => {
      const valid = {
        event: "frame",
        data: "base64data",
        timestamp: Date.now(),
        width: 1280,
        height: 720,
      };

      const result = FrameEventSchema.safeParse(valid);
      expect(result.success).toBe(true);
    });

    it("should validate log event", () => {
      const valid = {
        event: "log",
        level: "info",
        message: "Test message",
        timestamp: Date.now(),
        source: "browser",
      };

      const result = ObserveEventSchema.safeParse(valid);
      expect(result.success).toBe(true);
    });

    it("should validate network event", () => {
      const valid = {
        event: "network",
        requestId: "req-123",
        type: "request",
        url: "https://example.com",
        method: "GET",
        timestamp: Date.now(),
      };

      const result = ObserveEventSchema.safeParse(valid);
      expect(result.success).toBe(true);
    });
  });
});
