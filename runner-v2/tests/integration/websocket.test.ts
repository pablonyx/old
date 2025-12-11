import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import { WebSocket } from "ws";
import { createServer } from "http";
import { BrowserDriver } from "../../core/browserDriver.js";
import { createElementCache } from "../../core/cacheFactory.js";
import { createStepRepo } from "../../core/stepRepoFactory.js";
import { createContext, createConsoleLogger } from "../../core/context.js";
import { StealthConfig } from "../../core/config.js";
import { HandlerRegistry } from "../../core/dispatcher.js";
import { RunnerWebSocketServer } from "../../ws/server.js";
import { observe } from "../../observe/observeHandler.js";
import type { RunResult } from "../../core/protocol.js";

describe("WebSocket Server Integration", () => {
  let httpServer: ReturnType<typeof createServer>;
  let wsServer: RunnerWebSocketServer;
  let browserDriver: BrowserDriver;
  let wsClient: WebSocket;
  const PORT = 9330; // Use a different port to avoid conflicts

  beforeAll(async () => {
    // Skip URL validation in tests
    process.env.SKIP_URL_VALIDATION = 'true';

    // Setup server components
    const logger = createConsoleLogger("[Test] ");

    browserDriver = new BrowserDriver({
      headless: true,
      viewport: { width: 1280, height: 720 },
    });

    const page = await browserDriver.launch();
    const elementCache = await createElementCache({ logger });
    const stepRepo = await createStepRepo({
      runId: "test-run",
      logger
    });
    const registry = new HandlerRegistry();
    await registry.loadHandlers();

    const stealth = new StealthConfig({});
    const ctx = createContext(
      page,
      logger,
      "test-run",
      stepRepo,
      elementCache,
      observe,
      stealth
    );

    httpServer = createServer().listen(PORT);
    wsServer = new RunnerWebSocketServer(ctx, browserDriver, registry, httpServer);
  });

  afterEach(async () => {
    if (wsClient && wsClient.readyState === WebSocket.OPEN) {
      wsClient.close();
      await new Promise(resolve => wsClient.once("close", resolve));
    }
  });

  afterAll(async () => {
    await wsServer.close();
    await browserDriver.close();
    httpServer.close();
    delete process.env.SKIP_URL_VALIDATION;
  });

  it("should connect to control channel", async () => {
    wsClient = new WebSocket(`ws://localhost:${PORT}/control`);

    const connectMessage = await new Promise<any>((resolve) => {
      wsClient.once("message", (data) => {
        resolve(JSON.parse(data.toString()));
      });
    });

    expect(connectMessage.type).toBe("connected");
    expect(connectMessage.channel).toBe("control");
    expect(connectMessage.clientId).toMatch(/^client_/);
  });

  it("should execute GOTO command", async () => {
    wsClient = new WebSocket(`ws://localhost:${PORT}/control`);

    // Wait for connection
    await new Promise((resolve) => {
      wsClient.once("message", resolve);
    });

    // Send GOTO command
    const command = {
      type: "execute",
      payload: {
        id: "test-1",
        verb: "GOTO",
        args: {
          url: "about:blank"
        }
      }
    };

    wsClient.send(JSON.stringify(command));

    // Wait for result
    const result = await new Promise<RunResult>((resolve) => {
      wsClient.on("message", (data) => {
        const parsed = JSON.parse(data.toString());
        if (parsed.id === "test-1") {
          resolve(parsed);
        }
      });
    });

    expect(result.verb).toBe("GOTO");
    expect(result.status).toBe("passed");
  });

  it("should handle ping/pong messages", async () => {
    wsClient = new WebSocket(`ws://localhost:${PORT}/control`);

    // Wait for connection
    await new Promise((resolve) => {
      wsClient.once("message", resolve);
    });

    // Send ping
    wsClient.send(JSON.stringify({ type: "ping" }));

    // Wait for pong
    const pong = await new Promise<any>((resolve) => {
      wsClient.on("message", (data) => {
        const parsed = JSON.parse(data.toString());
        if (parsed.type === "pong") {
          resolve(parsed);
        }
      });
    });

    expect(pong.type).toBe("pong");
    expect(pong.timestamp).toBeDefined();
  });

  it("should dump steps", async () => {
    wsClient = new WebSocket(`ws://localhost:${PORT}/control`);

    // Wait for connection
    await new Promise((resolve) => {
      wsClient.once("message", resolve);
    });

    // Execute a command first
    wsClient.send(JSON.stringify({
      type: "execute",
      payload: {
        id: "test-2",
        verb: "GOTO",
        args: { url: "about:blank" },
        targetTab: 0
      }
    }));

    // Wait for execution
    await new Promise((resolve) => {
      wsClient.once("message", resolve);
    });

    // Dump steps
    wsClient.send(JSON.stringify({ type: "dumpSteps" }));

    // Wait for steps
    const response = await new Promise<any>((resolve) => {
      wsClient.on("message", (data) => {
        const parsed = JSON.parse(data.toString());
        if (parsed.type === "steps") {
          resolve(parsed);
        }
      });
    });

    expect(response.type).toBe("steps");
    expect(response.steps).toBeDefined();
    expect(Array.isArray(response.steps)).toBe(true);
  });

  it("should handle screenshot command", async () => {
    wsClient = new WebSocket(`ws://localhost:${PORT}/control`);

    // Wait for connection
    await new Promise((resolve) => {
      wsClient.once("message", resolve);
    });

    // Request screenshot
    wsClient.send(JSON.stringify({ type: "screenshot" }));

    // Wait for screenshot
    const response = await new Promise<any>((resolve) => {
      wsClient.on("message", (data) => {
        const parsed = JSON.parse(data.toString());
        if (parsed.type === "screenshot") {
          resolve(parsed);
        }
      });
    });

    expect(response.type).toBe("screenshot");
    expect(response.data).toBeDefined();
    expect(typeof response.data).toBe("string"); // Base64 string
  });

  it("should handle invalid command gracefully", async () => {
    wsClient = new WebSocket(`ws://localhost:${PORT}/control`);

    // Wait for connection
    await new Promise((resolve) => {
      wsClient.once("message", resolve);
    });

    // Send invalid command
    wsClient.send(JSON.stringify({
      type: "execute",
      payload: {
        id: "test-3",
        verb: "INVALID_VERB",
        args: {},
        targetTab: 0
      }
    }));

    // Wait for error
    const result = await new Promise<RunResult>((resolve) => {
      wsClient.on("message", (data) => {
        const parsed = JSON.parse(data.toString());
        if (parsed.id === "test-3") {
          resolve(parsed);
        }
      });
    });

    expect(result.status).toBe("error");
    expect(result.error).toContain("Unknown verb");
  });

  it("should connect to observe channel", async () => {
    wsClient = new WebSocket(`ws://localhost:${PORT}/observe`);

    const connectMessage = await new Promise<any>((resolve) => {
      wsClient.once("message", (data) => {
        resolve(JSON.parse(data.toString()));
      });
    });

    expect(connectMessage.type).toBe("connected");
    expect(connectMessage.channel).toBe("observe");
  });
});
