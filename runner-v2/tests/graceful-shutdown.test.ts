import { describe, it, expect, afterEach } from "vitest";
import { spawn, type ChildProcess } from "child_process";
import { WebSocket } from "ws";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));

describe("Graceful Shutdown", () => {
  let serverProcess: ChildProcess | null = null;

  afterEach(async () => {
    if (serverProcess && !serverProcess.killed) {
      serverProcess.kill("SIGKILL");
      await new Promise(resolve => setTimeout(resolve, 500));
    }
  });

  it("should shutdown gracefully on SIGTERM", async () => {
    // Start the server
    serverProcess = spawn("node", ["--loader", "tsx", join(__dirname, "../start.ts")], {
      env: {
        ...process.env,
        WS_PORT: "9223",
        HEADLESS: "true",
        NODE_ENV: "test",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });

    // Collect output
    let stdout = "";
    let stderr = "";

    serverProcess.stdout?.on("data", (data) => {
      stdout += data.toString();
    });

    serverProcess.stderr?.on("data", (data) => {
      stderr += data.toString();
    });

    // Wait for server to start
    await new Promise<void>((resolve) => {
      const checkInterval = setInterval(() => {
        if (stdout.includes("Runner v2 is ready (server mode)")) {
          clearInterval(checkInterval);
          resolve();
        }
      }, 100);

      // Timeout after 10 seconds
      setTimeout(() => {
        clearInterval(checkInterval);
        resolve();
      }, 10000);
    });

    expect(stdout).toContain("Runner v2 is ready (server mode)");

    // Connect a WebSocket client
    const ws = new WebSocket("ws://localhost:9223/control");

    await new Promise<void>((resolve, reject) => {
      ws.on("open", resolve);
      ws.on("error", reject);
    });

    // Send a test command
    ws.send(JSON.stringify({
      type: "ping"
    }));

    // Wait for pong response
    await new Promise<void>((resolve) => {
      ws.on("message", (data) => {
        const msg = JSON.parse(data.toString());
        if (msg.event === "pong") {
          resolve();
        }
      });
    });

    // Send SIGTERM
    serverProcess.kill("SIGTERM");

    // Wait for process to exit
    const exitCode = await new Promise<number>((resolve) => {
      serverProcess!.on("exit", (code) => {
        resolve(code ?? -1);
      });
    });

    // Verify graceful shutdown
    expect(exitCode).toBe(0);
    expect(stdout).toContain("Received SIGTERM");
    expect(stdout).toContain("WebSocket server shutting down");
    expect(stdout).toContain("Shutdown complete");

    ws.close();
  }, 30000);

  it("should exit with code 0 on graceful shutdown", async () => {
    // Start the server
    serverProcess = spawn("node", ["--loader", "tsx", join(__dirname, "../start.ts")], {
      env: {
        ...process.env,
        WS_PORT: "9224",
        HEADLESS: "true",
        NODE_ENV: "test",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });

    // Wait for server to start
    await new Promise<void>((resolve) => {
      let output = "";

      const onData = (data: Buffer) => {
        output += data.toString();
        if (output.includes("Runner v2 is ready")) {
          serverProcess!.stdout?.off("data", onData);
          resolve();
        }
      };

      serverProcess!.stdout?.on("data", onData);

      // Timeout
      setTimeout(resolve, 10000);
    });

    // Send SIGTERM immediately
    serverProcess.kill("SIGTERM");

    // Wait for exit
    const exitCode = await new Promise<number>((resolve) => {
      serverProcess!.on("exit", (code) => {
        resolve(code ?? -1);
      });
    });

    expect(exitCode).toBe(0);
  }, 20000);
});
