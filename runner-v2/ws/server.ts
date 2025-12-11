import { WebSocketServer, WebSocket } from "ws";
import type { Server } from "http";
import type { RunnerContext } from "../core/context.js";
import type { BrowserDriver } from "../core/browserDriver.js";
import type { CommandPayload, RunResult, ObserveEvent } from "../core/protocol.js";
import { dispatch, type HandlerRegistry } from "../core/dispatcher.js";
import {
  CommandPayloadSchema,
  ControlMessageSchema,
} from "../core/protocol.js";
import { Recorder } from "../record/recorder.js";
import { metrics } from "../core/metrics.js";

interface WebSocketClient {
  ws: WebSocket;
  channel: "control" | "observe";
  id: string;
  lastActivity: number;
}

export class RunnerWebSocketServer {
  private wss: WebSocketServer;
  private clients = new Map<string, WebSocketClient>();
  private controlClients = new Set<string>();
  private observeClients = new Set<string>();
  private commandQueue: CommandPayload[] = [];
  private isProcessing = false;
  private recorder: Recorder | null = null;
  private pingInterval: NodeJS.Timeout | null = null;
  private recordingMode = false;

  constructor(
    private readonly ctx: RunnerContext,
    private readonly browserDriver: BrowserDriver,
    private readonly registry: HandlerRegistry,
    server?: Server,
  ) {
    this.wss = new WebSocketServer(
      server ? { server } : { port: Number(process.env['WS_PORT']) || 9222 },
    );

    this.setupWebSocketServer();
    this.setupObserveStreams();
    this.setupRecorder();
    this.setupMetrics();
    this.setupPingPong();
  }

  private setupWebSocketServer(): void {
    this.wss.on("connection", (ws, req) => {
      const channel = this.getChannelFromPath(req.url || "");
      const clientId = this.generateClientId();

      const client: WebSocketClient = {
        ws,
        id: clientId,
        channel,
        lastActivity: Date.now(),
      };
      this.clients.set(clientId, client);

      if (channel === "control") {
        this.controlClients.add(clientId);
        this.ctx.logger.info("Control client connected", { clientId });
      } else {
        this.observeClients.add(clientId);
        this.ctx.logger.info("Observe client connected", { clientId });
      }

      ws.on("message", (data: WebSocket.RawData) => {
        // Record metrics
        metrics.incrementWebSocketMessage("received", channel);

        let message: string;
        if (typeof data === 'string') {
          message = data;
        } else if (Buffer.isBuffer(data)) {
          message = data.toString('utf8');
        } else if (data instanceof ArrayBuffer) {
          message = Buffer.from(data).toString('utf8');
        } else if (Array.isArray(data)) {
          message = Buffer.concat(data).toString('utf8');
        } else {
          message = String(data);
        }
        void this.handleMessage(client, message);
      });

      ws.on("close", () => {
        this.clients.delete(clientId);
        this.controlClients.delete(clientId);
        this.observeClients.delete(clientId);
        this.ctx.logger.info("Client disconnected", { clientId, channel });
      });

      ws.on("error", (error) => {
        this.ctx.logger.error("WebSocket error", { clientId, error: error.message });
      });

      // Send initial handshake
      this.ctx.logger.info("[WS] Sending handshake to client", {
        clientId,
        channel,
        browserReady: !!this.ctx.page,
        currentUrl: this.ctx.page?.url() || "no page"
      });

      this.sendToClient(client, {
        type: "connected",
        channel,
        clientId,
      });
    });
  }

  private setupObserveStreams(): void {
    // Set up frame streaming
    this.browserDriver.startFrameStream((frame) => {
      this.broadcastObserve(frame);
    });

    // Set up crash handler
    this.browserDriver.setCrashHandler(() => {
      const observeEvent: ObserveEvent = {
        event: "pageReloaded",
        timestamp: Date.now(),
      };
      this.broadcastObserve(observeEvent);
    });

    // Set up console logging
    this.ctx.page.on("console", (msg) => {
      const event: ObserveEvent = {
        event: "log",
        level: msg.type() as "log" | "info" | "warn" | "error",
        message: msg.text(),
        timestamp: Date.now(),
        source: "browser",
      };
      this.broadcastObserve(event);
    });

    // Set up network monitoring
    this.ctx.page.on("request", (request) => {
      const event: ObserveEvent = {
        event: "network",
        requestId: request.url(),
        type: "request",
        url: request.url(),
        method: request.method(),
        timestamp: Date.now(),
      };
      this.broadcastObserve(event);
    });

    this.ctx.page.on("response", (response) => {
      const event: ObserveEvent = {
        event: "network",
        requestId: response.url(),
        type: "response",
        url: response.url(),
        status: response.status(),
        timestamp: Date.now(),
      };
      this.broadcastObserve(event);
    });

    this.ctx.page.on("requestfailed", (request) => {
      const event: ObserveEvent = {
        event: "network",
        requestId: request.url(),
        type: "failed",
        url: request.url(),
        method: request.method(),
        timestamp: Date.now(),
      };
      this.broadcastObserve(event);
    });
  }

  private async handleMessage(client: WebSocketClient, message: string): Promise<void> {
    // Update last activity
    client.lastActivity = Date.now();

    try {
      const data = JSON.parse(message) as unknown;

      if (client.channel === "control") {
        await this.handleControlMessage(client, data);
      } else {
        this.ctx.logger.warn("Observe channel is read-only", { clientId: client.id });
      }
    } catch (error) {
      this.ctx.logger.error("Failed to handle message", {
        clientId: client.id,
        error: error instanceof Error ? error.message : String(error),
      });
      this.sendToClient(client, {
        type: "error",
        error: "Invalid message format",
      });
    }
  }

  private async handleControlMessage(
    client: WebSocketClient,
    data: unknown,
  ): Promise<void> {
    // First try to parse as control message
    const controlResult = ControlMessageSchema.safeParse(data);
    if (controlResult.success) {
      const msg = controlResult.data;

      switch (msg.type) {
        case "execute": {
          // Parse payload as command
          const cmdResult = CommandPayloadSchema.safeParse(msg.payload);
          if (cmdResult.success) {
            this.ctx.logger.info("[WS] Execute command received", {
              verb: cmdResult.data.verb,
              cmdId: cmdResult.data.id,
              args: cmdResult.data.args
            });
            await this.executeCommand(client, cmdResult.data);
          } else {
            this.ctx.logger.error("Invalid command payload", {
              errors: cmdResult.error.format(),
            });
          }
          break;
        }

        case "dumpSteps": {
          const stepsResult = this.ctx.stepRepo.getAll();
          const steps = stepsResult instanceof Promise ? await stepsResult : stepsResult;
          this.sendToClient(client, {
            event: "dumpSteps",
            steps: steps.map((s) => ({
              ...s,
              timestamp: new Date(s.timestamp).toISOString(),
            })),
          });
          break;
        }

        // Handle special messages that aren't commands
        case "ping": {
          this.sendToClient(client, {
            event: "pong",
            timestamp: Date.now(),
          });
          break;
        }

        case "domSnapshot": {
          await this.requestDomSnapshot(msg.id);
          break;
        }

        case "highlight": {
          if (typeof msg.selector === "string") {
            await this.highlightElement(msg.selector, msg.id);
          }
          break;
        }

        case "startRecording": {
          const result = await this.startRecordingMode();
          if (result) {
            this.sendToClient(client, {
              event: "recordingStarted",
              success: true,
              timestamp: Date.now(),
            });
          } else {
            this.sendToClient(client, {
              event: "recordingStarted",
              success: false,
              error: "Failed to inject recording script",
              timestamp: Date.now(),
            });
          }
          break;
        }

        case "stopRecording": {
          const steps = await this.stopRecordingMode();
          this.sendToClient(client, {
            event: "recordingStopped",
            steps,
            timestamp: Date.now(),
          });
          break;
        }

        case "getRecordingStatus": {
          this.sendToClient(client, {
            event: "recordingStatus",
            isRecording: this.recordingMode,
            timestamp: Date.now(),
          });
          break;
        }

        default: {
          this.ctx.logger.debug("Unknown control message type", { type: msg.type });
        }
      }
    } else {
      this.ctx.logger.error("Invalid control message format", {
        errors: controlResult.error.format(),
      });
    }
  }

  private async executeCommand(client: WebSocketClient, cmd: CommandPayload): Promise<void> {
    // Queue command and process
    this.commandQueue.push(cmd);
    await this.processCommandQueue(client);
  }

  private async processCommandQueue(client: WebSocketClient): Promise<void> {
    if (this.isProcessing || this.commandQueue.length === 0) {
      return;
    }

    this.isProcessing = true;

    while (this.commandQueue.length > 0) {
      const cmd = this.commandQueue.shift();
      if (!cmd) continue;

      try {
        // Switch to target tab if specified
        if (cmd.targetTab !== undefined && cmd.targetTab !== 0) {
          this.browserDriver.setCurrentTab(cmd.targetTab);
        }

        // Create context with current page and registry
        const page = this.browserDriver.getPage(cmd.targetTab ?? 0);
        if (!page) {
          throw new Error(`Tab ${cmd.targetTab ?? 0} not found or page not available`);
        }

        const tabAwareCtx = {
          ...this.ctx,
          page,
          browserDriver: this.browserDriver,
          registry: this.registry,
        };

        const result = await dispatch(cmd, tabAwareCtx, this.registry);

        // Record tab ID in result if applicable
        if (cmd.targetTab !== undefined) {
          result.store = { ...result.store, executedOnTab: cmd.targetTab };
        }

        this.sendToClient(client, result);
      } catch (error) {
        const errorResult: RunResult = {
          id: cmd.id,
          verb: cmd.verb,
          status: "error",
          error: error instanceof Error ? error.message : String(error),
        };
        this.sendToClient(client, errorResult);
      }
    }

    this.isProcessing = false;
  }

  private sendToClient(client: WebSocketClient, data: unknown): void {
    if (client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(JSON.stringify(data));
      metrics.incrementWebSocketMessage("sent", client.channel);
    }
  }

  private broadcastObserve(data: ObserveEvent): void {
    const message = JSON.stringify(data);
    for (const clientId of this.observeClients) {
      const client = this.clients.get(clientId);
      if (client && client.ws.readyState === WebSocket.OPEN) {
        client.ws.send(message);
      }
    }
  }

  private getChannelFromPath(path: string): "control" | "observe" {
    if (path.includes("/observe")) {
      return "observe";
    }
    return "control";
  }

  private generateClientId(): string {
    return `client_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  private setupPingPong(): void {
    // Check for idle clients every 5 seconds
    this.pingInterval = setInterval(() => {
      const now = Date.now();
      const idleThreshold = 25000; // 25 seconds

      // Check all clients for idle state
      for (const [clientId, client] of this.clients) {
        if (client.ws.readyState === WebSocket.OPEN) {
          const idleTime = now - client.lastActivity;

          // Send ping if idle for more than 25 seconds
          if (idleTime > idleThreshold) {
            const pingMessage = JSON.stringify({
              event: "ping",
              timestamp: now
            });
            client.ws.send(pingMessage);
            this.ctx.logger.debug("Sending ping to idle client", {
              clientId,
              idleTime: Math.round(idleTime / 1000) + "s"
            });
          }
        }
      }
    }, 5000); // Check every 5 seconds
  }

  private setupRecorder(): void {
    // Initialize recorder for DOM recording
    this.recorder = new Recorder(this.ctx.page, this.ctx);
  }

  private setupMetrics(): void {
    // Set up metrics callback to broadcast to observe clients
    metrics.setMetricCallback((event: ObserveEvent) => {
      this.broadcastObserve(event);
    });

    // Log initial metrics
    this.ctx.logger.info("Metrics collection enabled");
  }

  async close(): Promise<void> {
    this.ctx.logger.info("WebSocket server shutting down...");

    // Clear ping interval
    if (this.pingInterval) {
      clearInterval(this.pingInterval);
      this.pingInterval = null;
    }

    // Stop recorder if active
    if (this.recorder?.isActive()) {
      await this.recorder.stop();
    }

    // Wait for any pending command processing
    if (this.isProcessing) {
      this.ctx.logger.info("Waiting for pending commands to complete...");
      // Wait up to 5 seconds for processing to complete
      const timeout = 5000;
      const start = Date.now();
      while (this.isProcessing && (Date.now() - start) < timeout) {
        await new Promise(resolve => setTimeout(resolve, 100));
      }
    }

    // Drain pending messages for each client
    const drainPromises: Promise<void>[] = [];
    for (const client of this.clients.values()) {
      drainPromises.push(this.drainClient(client));
    }
    await Promise.all(drainPromises);

    // Close all client connections
    for (const client of this.clients.values()) {
      client.ws.close(1000, "Server shutting down");
    }

    // Close the server
    await new Promise<void>((resolve) => {
      this.wss.close(() => resolve());
    });

    this.ctx.logger.info("WebSocket server shutdown complete");
  }

  private async drainClient(client: WebSocketClient): Promise<void> {
    if (client.ws.readyState !== WebSocket.OPEN) {
      return;
    }

    // Wait for bufferedAmount to drain
    const timeout = 2000; // 2 second timeout
    const start = Date.now();

    while (client.ws.bufferedAmount > 0 && (Date.now() - start) < timeout) {
      await new Promise(resolve => setTimeout(resolve, 10));
    }

    if (client.ws.bufferedAmount > 0) {
      this.ctx.logger.warn("Client buffer not fully drained", {
        clientId: client.id,
        bufferedAmount: client.ws.bufferedAmount
      });
    }
  }

  private async requestDomSnapshot(id?: string): Promise<void> {
    try {
      const html = await this.ctx.page.content();
      const url = this.ctx.page.url();

      // Send DOM snapshot in the format expected by Studio
      const snapshotMessage = {
        event: 'domSnapshot',
        html,
        url,
        timestamp: Date.now(),
        id
      };

      // Broadcast to all control clients (not observe clients)
      for (const clientId of this.controlClients) {
        const client = this.clients.get(clientId);
        if (client) {
          this.sendToClient(client, snapshotMessage);
        }
      }
    } catch (error) {
      this.ctx.logger.error('Failed to get DOM snapshot', { error });
    }
  }

  private async highlightElement(selector: string, _id?: string): Promise<void> {
    try {
      await this.ctx.page.evaluate((sel) => {
        const element = document.querySelector(sel);
        if (element) {
          const rect = element.getBoundingClientRect();
          const highlight = document.createElement('div');
          highlight.style.position = 'fixed';
          highlight.style.left = `${rect.left}px`;
          highlight.style.top = `${rect.top}px`;
          highlight.style.width = `${rect.width}px`;
          highlight.style.height = `${rect.height}px`;
          highlight.style.border = '2px solid red';
          highlight.style.backgroundColor = 'rgba(255, 0, 0, 0.2)';
          highlight.style.pointerEvents = 'none';
          highlight.style.zIndex = '999999';
          highlight.id = 'keystone-highlight';

          // Remove any existing highlight
          const existing = document.getElementById('keystone-highlight');
          if (existing) existing.remove();

          document.body.appendChild(highlight);

          // Remove after 2 seconds
          setTimeout(() => highlight.remove(), 2000);
        }
      }, selector);
    } catch (error) {
      this.ctx.logger.error('Failed to highlight element', { error, selector });
    }
  }

  private async startRecordingMode(): Promise<boolean> {
    try {
      await this.recorder?.start();
      this.recordingMode = true;
      return true;
    } catch (error) {
      this.ctx.logger.error("Failed to start recording mode", { error });
      return false;
    }
  }

  private async stopRecordingMode(): Promise<number> {
    try {
      const events = await this.recorder?.stop();
      this.recordingMode = false;
      return events?.length || 0;
    } catch (error) {
      this.ctx.logger.error("Failed to stop recording mode", { error });
      return 0;
    }
  }
}
