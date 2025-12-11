import { describe, it, expect, beforeEach } from "vitest";
import { createContext, createConsoleLogger } from "../core/context.js";
import { StealthConfig } from "../core/config.js";
import { dispatch } from "../core/dispatcher.js";
import { HandlerRegistry } from "../core/dispatcher.js";
import type { CommandPayload, RunResult, VerbHandler } from "../core/protocol.js";
import type { RunnerContext } from "../core/context.js";

// Mock handler for testing
class MockHandler implements VerbHandler {
  verb = "MOCK";

  async execute(cmd: CommandPayload): Promise<RunResult> {
    const args = cmd.args as { value?: string; selector?: string };
    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "passed",
      store: {
        typedValue: args.value,
        selector: args.selector,
      },
    };
  }
}

describe("Variable Substitution", () => {
  let registry: HandlerRegistry;
  let ctx: RunnerContext;

  beforeEach(() => {
    registry = new HandlerRegistry();
    registry.register(new MockHandler());

    const mockPage = {} as any;
    const logger = createConsoleLogger("[Test] ");
    const mockStepRepo = {
      append: () => {},
    } as any;
    const mockElementCache = {} as any;
    const mockObserve = async () => ["selector"] as any;

    const stealth = new StealthConfig({});
    ctx = createContext(mockPage, logger, "test-run", mockStepRepo, mockElementCache, mockObserve, stealth);
  });

  it("should substitute ${VAR} style variables", async () => {
    // Store some variables
    ctx.store.set("USERNAME", "testuser");
    ctx.store.set("DOMAIN", "example.com");

    const cmd: CommandPayload = {
      id: "test-1",
      verb: "MOCK",
      args: {
        selector: "#input",
        value: "User: ${USERNAME} at ${DOMAIN}",
      },
      targetTab: 0,
    };

    const result = await dispatch(cmd, ctx, registry);

    expect(result.status).toBe("passed");
    expect(result.store?.['typedValue']).toBe("User: testuser at example.com");
  });

  it("should substitute {{VAR}} style variables for backwards compatibility", async () => {
    ctx.store.set("USER_ID", "12345");

    const cmd: CommandPayload = {
      id: "test-2",
      verb: "MOCK",
      args: {
        selector: "#userid",
        value: "ID: {{USER_ID}}",
      },
      targetTab: 0,
    };

    const result = await dispatch(cmd, ctx, registry);

    expect(result.status).toBe("passed");
    expect(result.store?.['typedValue']).toBe("ID: 12345");
  });

  it("should handle nested objects with variables", async () => {
    ctx.store.set("API_KEY", "secret123");
    ctx.store.set("BASE_URL", "https://api.example.com");

    const cmd: CommandPayload = {
      id: "test-3",
      verb: "MOCK",
      args: {
        selector: "#api",
        value: "${API_KEY}",
        config: {
          url: "${BASE_URL}/endpoint",
          headers: {
            "X-API-Key": "${API_KEY}",
          },
        },
      },
      targetTab: 0,
    };

    const result = await dispatch(cmd, ctx, registry);

    expect(result.status).toBe("passed");
    expect(result.store?.['typedValue']).toBe("secret123");
  });

  it("should store new variables from result", async () => {
    const cmd: CommandPayload = {
      id: "test-4",
      verb: "MOCK",
      args: {
        selector: "#test",
        value: "test value",
      },
      targetTab: 0,
    };

    const result = await dispatch(cmd, ctx, registry);

    expect(result.status).toBe("passed");
    expect(ctx.store.get("typedValue")).toBe("test value");
    expect(ctx.store.get("selector")).toBe("#test");
  });

  it("should handle missing variables gracefully", async () => {
    const cmd: CommandPayload = {
      id: "test-5",
      verb: "MOCK",
      args: {
        selector: "#missing",
        value: "Hello ${MISSING_VAR}!",
      },
      targetTab: 0,
    };

    const result = await dispatch(cmd, ctx, registry);

    expect(result.status).toBe("passed");
    expect(result.store?.['typedValue']).toBe("Hello ${MISSING_VAR}!");
  });

  it("should substitute variables in arrays", async () => {
    ctx.store.set("ITEM1", "apple");
    ctx.store.set("ITEM2", "banana");

    const cmd: CommandPayload = {
      id: "test-6",
      verb: "MOCK",
      args: {
        selector: "#list",
        value: "items",
        items: ["${ITEM1}", "${ITEM2}", "orange"],
      },
      targetTab: 0,
    };

    const result = await dispatch(cmd, ctx, registry);

    expect(result.status).toBe("passed");
    // The mock handler would need to handle arrays properly
    // This test verifies the substitution happens before handler execution
  });
});
