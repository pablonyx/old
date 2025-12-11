import { RunnerMessage, RunnerResponse } from '../types';
import * as messages from '../messages';

export interface RunnerClientOptions {
  timeout?: number;
  reconnect?: boolean;
  reconnectDelay?: number;
  maxReconnectAttempts?: number;
}

export class RunnerClient {
  private ws: WebSocket | null = null;
  private pendingRequests = new Map<string, {
    resolve: (response: RunnerResponse) => void;
    reject: (error: Error) => void;
    timeout: NodeJS.Timeout;
  }>();
  private messageHandlers = new Map<string, (message: any) => void>();
  private options: Required<RunnerClientOptions>;
  private reconnectAttempts = 0;

  constructor(private url: string, options: RunnerClientOptions = {}) {
    this.options = {
      timeout: options.timeout ?? 30000,
      reconnect: options.reconnect ?? true,
      reconnectDelay: options.reconnectDelay ?? 1000,
      maxReconnectAttempts: options.maxReconnectAttempts ?? 5,
    };
  }

  async connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(this.url);

      this.ws.onopen = () => {
        this.reconnectAttempts = 0;
        resolve();
      };

      this.ws.onerror = (error: Event) => {
        reject(new Error(`WebSocket error: ${error.type}`));
      };

      this.ws.onclose = () => {
        this.handleDisconnect();
      };

      this.ws.onmessage = (event: MessageEvent) => {
        this.handleMessage(JSON.parse(event.data));
      };
    });
  }

  private handleMessage(message: RunnerMessage | RunnerResponse) {
    // Check if this is a response to a pending request
    if ('id' in message && this.pendingRequests.has(message.id)) {
      const pending = this.pendingRequests.get(message.id)!;
      clearTimeout(pending.timeout);
      this.pendingRequests.delete(message.id);
      pending.resolve(message as RunnerResponse);
      return;
    }

    // Otherwise, dispatch to registered handlers
    const handler = this.messageHandlers.get(message.type);
    if (handler) {
      handler(message);
    }
  }

  private handleDisconnect() {
    // Reject all pending requests
    for (const [id, pending] of this.pendingRequests) {
      clearTimeout(pending.timeout);
      pending.reject(new Error('Connection closed'));
    }
    this.pendingRequests.clear();

    // Attempt reconnection
    if (this.options.reconnect && this.reconnectAttempts < this.options.maxReconnectAttempts) {
      this.reconnectAttempts++;
      setTimeout(() => {
        this.connect().catch(() => {
          // Reconnection failed, will retry
        });
      }, this.options.reconnectDelay * this.reconnectAttempts);
    }
  }

  async send<T extends Omit<RunnerMessage, 'id' | 'timestamp'>>(message: T): Promise<RunnerResponse> {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      throw new Error('WebSocket is not connected');
    }

    const id = typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    const timestamp = Date.now();
    const fullMessage = { ...message, id, timestamp };

    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pendingRequests.delete(id);
        reject(new Error(`Request timed out: ${message.type}`));
      }, this.options.timeout);

      this.pendingRequests.set(id, { resolve, reject, timeout });
      this.ws!.send(JSON.stringify(fullMessage));
    });
  }

  on(type: string, handler: (message: any) => void) {
    this.messageHandlers.set(type, handler);
  }

  off(type: string) {
    this.messageHandlers.delete(type);
  }

  close() {
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }

  // Convenience methods for common operations
  async startSession(sessionId: string, startUrl: string, options?: messages.StartSession['options']) {
    return this.send({
      type: 'runner.startSession' as const,
      sessionId,
      startUrl,
      options,
    });
  }

  async navigate(url: string, waitUntil?: messages.Navigate['waitUntil']) {
    return this.send({
      type: 'runner.navigate' as const,
      url,
      waitUntil,
    });
  }

  async click(selector: string, options?: messages.Click['options']) {
    return this.send({
      type: 'runner.click' as const,
      selector,
      options,
    });
  }

  async type(selector: string, text: string, options?: messages.Type['options']) {
    return this.send({
      type: 'runner.type' as const,
      selector,
      text,
      options,
    });
  }

  async executeStep(id: string, step: messages.ExecuteStep['step']) {
    return this.send({
      type: 'runner.executeStep' as const,
      id,
      step,
    });
  }

  async setGeolocation(latitude: number, longitude: number, accuracy?: number) {
    return this.send({
      type: 'runner.setGeolocation' as const,
      latitude,
      longitude,
      accuracy,
    });
  }

  async startScreencast(options?: Omit<messages.StartScreencast, 'type'>) {
    return this.send({
      type: 'runner.startScreencast' as const,
      ...options,
    });
  }

  async captureScreenshot(options?: Omit<messages.CaptureScreenshot, 'type'>) {
    return this.send({
      type: 'runner.captureScreenshot' as const,
      ...options,
    });
  }
}
