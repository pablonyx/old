import { Page } from 'playwright-core';

export interface NetworkEvent {
  type: 'request' | 'response' | 'failed';
  requestId: string;
  url: string;
  method?: string;
  status?: number;
  headers?: Record<string, string>;
  timestamp: number;
  resourceType?: string;
  error?: string;
}

export class NetworkRecorder {
  private events: NetworkEvent[] = [];
  private recording = false;
  private onEvent?: (event: NetworkEvent) => void;

  constructor(private page: Page) {}

  start(onEvent?: (event: NetworkEvent) => void): void {
    if (this.recording) {
      return;
    }

    this.onEvent = onEvent;
    this.recording = true;

    // Listen to requests
    this.page.on('request', (request) => {
      const event: NetworkEvent = {
        type: 'request',
        requestId: request.url(),
        url: request.url(),
        method: request.method(),
        headers: request.headers(),
        timestamp: Date.now(),
        resourceType: request.resourceType(),
      };
      this.recordEvent(event);
    });

    // Listen to responses
    this.page.on('response', (response) => {
      const event: NetworkEvent = {
        type: 'response',
        requestId: response.url(),
        url: response.url(),
        status: response.status(),
        headers: response.headers(),
        timestamp: Date.now(),
      };
      this.recordEvent(event);
    });

    // Listen to failures
    this.page.on('requestfailed', (request) => {
      const event: NetworkEvent = {
        type: 'failed',
        requestId: request.url(),
        url: request.url(),
        method: request.method(),
        timestamp: Date.now(),
        error: request.failure()?.errorText,
      };
      this.recordEvent(event);
    });
  }

  stop(): void {
    this.recording = false;
    this.page.removeAllListeners('request');
    this.page.removeAllListeners('response');
    this.page.removeAllListeners('requestfailed');
  }

  private recordEvent(event: NetworkEvent): void {
    this.events.push(event);
    if (this.onEvent) {
      this.onEvent(event);
    }
  }

  getEvents(): NetworkEvent[] {
    return [...this.events];
  }

  clear(): void {
    this.events = [];
  }
}
