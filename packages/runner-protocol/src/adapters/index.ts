import { RunnerMessage, RunnerResponse } from '../types';

export interface RunnerAdapter {
  // Connection management
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  isConnected(): boolean;

  // Message handling
  send(message: RunnerMessage): Promise<void>;
  receive(): Promise<RunnerMessage>;

  // Event handling
  on(event: 'message', handler: (message: RunnerMessage) => void): void;
  on(event: 'error', handler: (error: Error) => void): void;
  on(event: 'close', handler: () => void): void;
  off(event: string, handler?: Function): void;

  // Metadata
  getSessionId(): string;
  getCapabilities(): Record<string, boolean>;
}

export abstract class BaseRunnerAdapter implements RunnerAdapter {
  protected eventHandlers = new Map<string, Set<Function>>();
  protected connected = false;

  abstract connect(): Promise<void>;
  abstract disconnect(): Promise<void>;
  abstract send(message: RunnerMessage): Promise<void>;
  abstract receive(): Promise<RunnerMessage>;
  abstract getSessionId(): string;
  abstract getCapabilities(): Record<string, boolean>;

  isConnected(): boolean {
    return this.connected;
  }

  on(event: string, handler: Function): void {
    if (!this.eventHandlers.has(event)) {
      this.eventHandlers.set(event, new Set());
    }
    this.eventHandlers.get(event)!.add(handler);
  }

  off(event: string, handler?: Function): void {
    if (!handler) {
      this.eventHandlers.delete(event);
    } else {
      this.eventHandlers.get(event)?.delete(handler);
    }
  }

  protected emit(event: string, ...args: any[]): void {
    const handlers = this.eventHandlers.get(event);
    if (handlers) {
      for (const handler of handlers) {
        handler(...args);
      }
    }
  }
}
