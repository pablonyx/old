#!/usr/bin/env tsx
/**
 * Debug helper for testing individual handlers
 * Usage: HANDLER=CLICK tsx tests/debug-handler.ts
 */

import { BrowserDriver } from "../core/browserDriver.js";
import { createElementCache } from "../core/cacheFactory.js";
import { createStepRepo } from "../core/stepRepoFactory.js";
import { createContext, createConsoleLogger } from "../core/context.js";
import { StealthConfig } from "../core/config.js";
import { HandlerRegistry } from "../core/dispatcher.js";
import { dispatch } from "../core/dispatcher.js";
import { observe } from "../observe/observeHandler.js";
import type { CommandPayload } from "../core/protocol.js";

async function main() {
  const handlerName = process.env['HANDLER'] || 'CLICK';
  const logger = createConsoleLogger("[Debug] ");

  logger.info(`Debugging handler: ${handlerName}`);

  // Initialize components
  const browserDriver = new BrowserDriver({ headless: false });
  const page = await browserDriver.launch();

  const elementCache = await createElementCache({ logger });
  const stepRepo = await createStepRepo({ runId: "debug", logger });
  const registry = new HandlerRegistry();

  await registry.loadHandlers();

  if (!registry.getHandler(handlerName)) {
    logger.error(`Handler not found: ${handlerName}`);
    logger.info(`Available handlers: ${registry.getVerbs().join(", ")}`);
    process.exit(1);
  }

  const stealth = new StealthConfig({});
  const ctx = createContext(page, logger, "debug", stepRepo, elementCache, observe, stealth);

  // Navigate to a test page
  await page.goto("https://example.com");

  // Example command for the handler
  const exampleCommands: Record<string, CommandPayload> = {
    CLICK: {
      id: "debug-1",
      verb: "CLICK",
      args: {
        selector: "a",
        waitForNavigation: false,
      },
      targetTab: 0,
    },
    TYPE: {
      id: "debug-2",
      verb: "TYPE",
      args: {
        selector: "input",
        value: "Debug test",
        clearFirst: true,
      },
      targetTab: 0,
    },
    GOTO: {
      id: "debug-3",
      verb: "GOTO",
      args: {
        url: "https://github.com",
      },
      targetTab: 0,
    },
    STORE: {
      id: "debug-4",
      verb: "STORE",
      args: {
        variableName: "PAGE_TITLE",
        extractionMethod: "javascript",
        javascriptCode: "document.title",
      },
      targetTab: 0,
    },
  };

  const cmd = exampleCommands[handlerName] || {
    id: "debug-custom",
    verb: handlerName,
    args: {},
    targetTab: 0,
  };

  logger.info("Executing command:", cmd);

  try {
    const result = await dispatch(cmd, ctx, registry);
    logger.info("Result:", result);

    // if (result.store) {
    //   logger.info("Stored variables:", result.store);
    // }
  } catch (error) {
    logger.error("Execution failed:", error);
  }

  // Keep browser open for inspection
  logger.info("Browser will stay open. Press Ctrl+C to exit.");

  // Prevent process from exiting
  await new Promise(() => {});
}

main().catch(console.error);
