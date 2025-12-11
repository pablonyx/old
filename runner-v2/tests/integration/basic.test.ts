import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type { Page } from "playwright";
import { BrowserDriver } from "../../core/browserDriver.js";
import { ElementCache } from "../../core/elementCache.js";
import { StepRepo } from "../../core/stepRepo.js";
import { createContext, createConsoleLogger } from "../../core/context.js";
import { StealthConfig } from "../../core/config.js";
import { HandlerRegistry, dispatch } from "../../core/dispatcher.js";
import type { CommandPayload } from "../../core/protocol.js";

describe("Basic integration test", () => {
  let browserDriver: BrowserDriver;
  let page: Page;
  let registry: HandlerRegistry;
  let elementCache: ElementCache;
  let stepRepo: StepRepo;

  beforeAll(async () => {
    // Set up test environment
    browserDriver = new BrowserDriver({ headless: true });
    page = await browserDriver.launch();

    elementCache = new ElementCache();
    stepRepo = new StepRepo();
    registry = new HandlerRegistry();

    // Register handlers manually for testing
    const clickHandler = await import("../../handlers/CLICK.js");
    const typeHandler = await import("../../handlers/TYPE.js");

    registry.register({
      verb: clickHandler.verb,
      execute: clickHandler.execute,
    });

    registry.register({
      verb: typeHandler.verb,
      execute: typeHandler.execute,
    });
  });

  afterAll(async () => {
    await browserDriver.close();
  });

  it("should execute CLICK command", async () => {
    // Navigate to a test page
    await page.goto("data:text/html,<button id='test-btn'>Click me</button>");

    // Create context with mock LLM
    const logger = createConsoleLogger("[Test] ");
    const mockObserve = (): Promise<string[]> => Promise.resolve(["#test-btn"]);
    const stealth = new StealthConfig({});
    const ctx = createContext(page, logger, "test-run", stepRepo, elementCache, mockObserve, stealth);

    // Create command
    const command: CommandPayload = {
      id: "cmd-1",
      verb: "CLICK",
      args: {
        selector: "#test-btn",
      },
      targetTab: 0,
    };

    // Execute command
    const result = await dispatch(command, ctx, registry);

    // Verify result
    expect(result.status).toBe("passed");
    expect(result.id).toBe("cmd-1");
    expect(result.verb).toBe("CLICK");
    expect(result.error).toBeUndefined();
  });

  it("should execute TYPE command", async () => {
    // Navigate to a test page
    await page.goto("data:text/html,<input id='test-input' type='text' />");

    // Create context
    const logger = createConsoleLogger("[Test] ");
    const mockObserve = (): Promise<string[]> => Promise.resolve(["#test-input"]);
    const stealth = new StealthConfig({});
    const ctx = createContext(page, logger, "test-run", stepRepo, elementCache, mockObserve, stealth);

    // Create command
    const command: CommandPayload = {
      id: "cmd-2",
      verb: "TYPE",
      args: {
        selector: "#test-input",
        text: "Hello World",
      },
      targetTab: 0,
    };

    // Execute command
    const result = await dispatch(command, ctx, registry);

    // Verify result
    expect(result.status).toBe("passed");
    expect(result.store?.['typedValue']).toBe("Hello World");

    // Verify input value
    const value = await page.$eval("#test-input", (el: HTMLInputElement) => el.value);
    expect(value).toBe("Hello World");
  });

  it("should handle errors gracefully", async () => {
    const logger = createConsoleLogger("[Test] ");
    const mockObserve = (): Promise<string[]> => Promise.resolve([]);
    const stealth = new StealthConfig({});
    const ctx = createContext(page, logger, "test-run", stepRepo, elementCache, mockObserve, stealth);

    // Create command with non-existent selector
    const command: CommandPayload = {
      id: "cmd-3",
      verb: "CLICK",
      args: {
        selector: "#non-existent",
      },
      targetTab: 0,
    };

    // Execute command
    const result = await dispatch(command, ctx, registry);

    // Verify error result
    expect(result.status).toBe("error");
    expect(result.error).toContain("Element not found");
  });

  it("should use element cache", async () => {
    // Navigate to a test page
    await page.goto("data:text/html,<button id='cached-btn'>Cached</button>");

    const logger = createConsoleLogger("[Test] ");
    const mockObserve = (): Promise<string[]> => Promise.resolve(["#cached-btn"]);
    const stealth = new StealthConfig({});
    const ctx = createContext(page, logger, "test-run", stepRepo, elementCache, mockObserve, stealth);

    // First click - should cache
    const command1: CommandPayload = {
      id: "cmd-4",
      verb: "CLICK",
      args: {
        targetDescription: "Cached button",
      },
      targetTab: 0,
    };

    const result1 = await dispatch(command1, ctx, registry);
    expect(result1.status).toBe("passed");
    expect(result1.cacheKey).toBeDefined();

    // Check cache
    const cacheKey = `${page.url()}:Cached button`;
    const cached = elementCache.get(cacheKey);
    expect(cached).toBeDefined();
    expect(cached?.selector).toBe("#cached-btn");

    // Second click - should use cache
    const command2: CommandPayload = {
      id: "cmd-5",
      verb: "CLICK",
      args: {
        targetDescription: "Cached button",
      },
      targetTab: 0,
    };

    const result2 = await dispatch(command2, ctx, registry);
    expect(result2.status).toBe("passed");
  });
});
