import type { Page, Request, Response } from "playwright";
import type { Logger } from "./context.js";
import { getArtifactCollector } from "./artifactCollector.js";
import type { EventEmitter } from "./eventEmitter.js";

interface HAREntry {
  startedDateTime: string;
  time: number;
  request: {
    method: string;
    url: string;
    httpVersion: string;
    headers: Array<{ name: string; value: string }>;
    queryString: Array<{ name: string; value: string }>;
    postData?: {
      mimeType: string;
      text: string;
    };
    bodySize: number;
  };
  response: {
    status: number;
    statusText: string;
    httpVersion: string;
    headers: Array<{ name: string; value: string }>;
    content: {
      size: number;
      mimeType: string;
      text?: string;
    };
    bodySize: number;
    redirectURL?: string;
  };
  cache: {};
  timings: {
    send: number;
    wait: number;
    receive: number;
  };
}

export interface HARLog {
  log: {
    version: string;
    creator: {
      name: string;
      version: string;
    };
    entries: HAREntry[];
  };
}

export class NetworkCollector {
  private entries: HAREntry[] = [];
  private requestMap = new Map<string, { request: Request; startTime: number }>();
  private logger: Logger;
  private maxEntries = 1000; // Limit entries to prevent memory issues
  private eventEmitter?: EventEmitter;

  constructor(logger: Logger, eventEmitter?: EventEmitter) {
    this.logger = logger;
    if (eventEmitter) {
      this.eventEmitter = eventEmitter;
    }
  }

  setEventEmitter(eventEmitter: EventEmitter): void {
    this.eventEmitter = eventEmitter;
  }

  setupListeners(page: Page): void {
    // Track requests
    page.on('request', (request: Request) => {
      try {
        const url = request.url();
        this.logger.debug(`[NetworkCollector] Request detected: ${request.method()} ${url.substring(0, 100)}`);

        const requestId = this.getRequestId(request);
        const startTime = Date.now();
        this.requestMap.set(requestId, {
          request,
          startTime
        });

        // Emit network event for request phase
        if (this.eventEmitter) {
          this.logger.info(`[NetworkCollector] Emitting request event for ${url.substring(0, 50)}`);
          this.eventEmitter.emit('network', {
            ts: new Date(startTime).toISOString(),
            phase: 'request',
            url: url,
            method: request.method(),
            headers: request.headers()
          });
        } else {
          this.logger.debug('[NetworkCollector] No event emitter available for request event');
        }

        // Clean up old requests if map gets too large
        if (this.requestMap.size > this.maxEntries * 2) {
          const oldestKeys = Array.from(this.requestMap.keys()).slice(0, this.maxEntries);
          oldestKeys.forEach(key => this.requestMap.delete(key));
        }
      } catch (error) {
        this.logger.error('[NetworkCollector] Failed to track request', { error });
      }
    });

    // Track responses
    page.on('response', async (response: Response) => {
      try {
        const request = response.request();
        const url = request.url();
        this.logger.debug(`[NetworkCollector] Response detected: ${response.status()} ${url.substring(0, 100)}`);

        const requestId = this.getRequestId(request);
        const requestData = this.requestMap.get(requestId);

        if (!requestData) {
          this.logger.debug('[NetworkCollector] Response without tracked request, skipping');
          return; // Request wasn't tracked
        }

        const endTime = Date.now();
        const duration = endTime - requestData.startTime;

        // Build HAR entry
        const entry: HAREntry = {
          startedDateTime: new Date(requestData.startTime).toISOString(),
          time: duration,
          request: {
            method: request.method(),
            url: request.url(),
            httpVersion: 'HTTP/1.1',
            headers: this.headersToHAR(request.headers()),
            queryString: this.parseQueryString(request.url()),
            bodySize: request.postData()?.length || -1
          },
          response: {
            status: response.status(),
            statusText: response.statusText(),
            httpVersion: 'HTTP/1.1',
            headers: this.headersToHAR(response.headers()),
            content: {
              size: 0,
              mimeType: response.headers()['content-type'] || 'application/octet-stream'
            },
            bodySize: -1
          },
          cache: {},
          timings: {
            send: 0,
            wait: duration * 0.8, // Approximate
            receive: duration * 0.2 // Approximate
          }
        };

        // Add post data if present
        const postData = request.postData();
        if (postData) {
          entry.request.postData = {
            mimeType: request.headers()['content-type'] || 'application/octet-stream',
            text: postData
          };
        }

        // Try to get response size
        const contentLength = response.headers()['content-length'];
        if (contentLength) {
          entry.response.content.size = parseInt(contentLength, 10);
          entry.response.bodySize = parseInt(contentLength, 10);
        }

        // For text responses, try to capture the body (increased limit for larger responses)
        const contentType = response.headers()['content-type'] || '';
        const contentLengthNum = contentLength ? parseInt(contentLength, 10) : 0;

        // Increased limit to 10MB to capture most API responses
        if (this.isTextContent(contentType)) {
          if (!contentLength || contentLengthNum < 10000000) {
            try {
              const text = await response.text();
              entry.response.content.text = text;
              entry.response.content.size = text.length;
              entry.response.bodySize = text.length;
            } catch (error) {
              // Log error but continue
              this.logger.debug('[NetworkCollector] Failed to capture response body', { error, url: url.substring(0, 100) });
            }
          } else {
            // Log when response is too large
            this.logger.info(`[NetworkCollector] Response body too large (${contentLengthNum} bytes), skipping capture for ${url.substring(0, 100)}`);
            entry.response.content.text = `[Response too large: ${contentLengthNum} bytes]`;
          }
        }

        // Add entry to collection
        this.entries.push(entry);
        if (this.entries.length > this.maxEntries) {
          this.entries.shift();
        }

        // Emit network event for response phase
        if (this.eventEmitter) {
          this.eventEmitter.emit('network', {
            ts: new Date().toISOString(),
            phase: 'response',
            url: url,
            method: request.method(),
            status: response.status(),
            statusText: response.statusText(),
            headers: response.headers(),
            responseBody: entry.response.content.text,
            size: entry.response.content.size,
            duration: duration
          });
        }

        // Also push to artifact collector for timeline
        const artifactCollector = getArtifactCollector();
        if (artifactCollector) {
          // Convert headers to object format
          const requestHeaders: Record<string, string> = {};
          entry.request.headers.forEach(h => { requestHeaders[h.name] = h.value; });

          const responseHeaders: Record<string, string> = {};
          entry.response.headers.forEach(h => { responseHeaders[h.name] = h.value; });

          artifactCollector.addNetworkEvent({
            timestamp: entry.startedDateTime,
            method: entry.request.method,
            url: entry.request.url,
            status: entry.response.status,
            statusText: entry.response.statusText,
            duration: entry.time,
            contentType: entry.response.content.mimeType,
            size: entry.response.content.size,
            requestHeaders,
            responseHeaders,
            ...(entry.request.postData?.text && { requestBody: entry.request.postData.text }),
            ...(entry.response.content.text && { responseText: entry.response.content.text })
          });
        }

        // Clean up request map
        this.requestMap.delete(requestId);
      } catch (error) {
        this.logger.error('[NetworkCollector] Failed to track response', { error });
      }
    });

    // Track failed requests
    page.on('requestfailed', (request: Request) => {
      try {
        const requestId = this.getRequestId(request);
        const requestData = this.requestMap.get(requestId);

        if (!requestData) {
          return;
        }

        const endTime = Date.now();
        const duration = endTime - requestData.startTime;

        // Build HAR entry for failed request
        const entry: HAREntry = {
          startedDateTime: new Date(requestData.startTime).toISOString(),
          time: duration,
          request: {
            method: request.method(),
            url: request.url(),
            httpVersion: 'HTTP/1.1',
            headers: this.headersToHAR(request.headers()),
            queryString: this.parseQueryString(request.url()),
            bodySize: request.postData()?.length || -1
          },
          response: {
            status: 0,
            statusText: request.failure()?.errorText || 'Failed',
            httpVersion: 'HTTP/1.1',
            headers: [],
            content: {
              size: 0,
              mimeType: 'text/plain'
            },
            bodySize: 0
          },
          cache: {},
          timings: {
            send: 0,
            wait: duration,
            receive: 0
          }
        };

        this.entries.push(entry);
        if (this.entries.length > this.maxEntries) {
          this.entries.shift();
        }

        // Emit network event for failed phase
        if (this.eventEmitter) {
          this.eventEmitter.emit('network', {
            ts: new Date().toISOString(),
            phase: 'failed',
            url: request.url(),
            method: request.method(),
            error: request.failure()?.errorText || 'Failed',
            duration: duration
          });
        }

        // Also push to artifact collector for timeline (failed request)
        const artifactCollector = getArtifactCollector();
        if (artifactCollector) {
          artifactCollector.addNetworkEvent({
            timestamp: entry.startedDateTime,
            method: entry.request.method,
            url: entry.request.url,
            status: 0, // Failed request
            duration: entry.time
          });
        }

        this.requestMap.delete(requestId);
      } catch (error) {
        this.logger.error('[NetworkCollector] Failed to track failed request', { error });
      }
    });

    this.logger.info('[NetworkCollector] Network listeners set up');
  }

  private getRequestId(request: Request): string {
    // Generate a unique ID for the request
    // Use request's internal ID if available, otherwise generate one
    const internalId = (request as any)._guid || (request as any)._requestId;
    if (internalId) {
      return internalId;
    }
    // Fallback to generated ID
    return `${request.url()}_${Date.now()}_${Math.random()}`;
  }

  private headersToHAR(headers: Record<string, string>): Array<{ name: string; value: string }> {
    return Object.entries(headers).map(([name, value]) => ({ name, value }));
  }

  private parseQueryString(url: string): Array<{ name: string; value: string }> {
    try {
      const urlObj = new URL(url);
      const params: Array<{ name: string; value: string }> = [];
      urlObj.searchParams.forEach((value, name) => {
        params.push({ name, value });
      });
      return params;
    } catch {
      return [];
    }
  }

  private isTextContent(contentType: string): boolean {
    const textTypes = [
      'text/',
      'application/json',
      'application/xml',
      'application/javascript',
      'application/x-www-form-urlencoded'
    ];
    return textTypes.some(type => contentType.includes(type));
  }

  getHAR(): HARLog {
    return {
      log: {
        version: "1.2",
        creator: {
          name: "runner-v2",
          version: "0.1.0"
        },
        entries: this.entries
      }
    };
  }

  getEntries(): HAREntry[] {
    return this.entries;
  }

  clear(): void {
    this.entries = [];
    this.requestMap.clear();
  }

  getEntryCount(): number {
    return this.entries.length;
  }
}
