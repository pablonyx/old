import type { Page, ConsoleMessage } from "playwright";
import type { Logger } from "./context.js";
import { getArtifactCollector } from "./artifactCollector.js";
import type { EventEmitter } from "./eventEmitter.js";

export interface ConsoleLog {
  ts: string;
  level: string;
  message: string;
  args?: any[];
  url?: string;
  lineNumber?: number;
  columnNumber?: number;
}

export class ConsoleCollector {
  private logs: ConsoleLog[] = [];
  private logger: Logger;
  private maxLogs = 5000; // Ring buffer size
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
    page.on('console', async (msg: ConsoleMessage) => {
      try {
        // Get message details
        const log: ConsoleLog = {
          ts: new Date().toISOString(),
          level: msg.type(),
          message: msg.text(),
          url: msg.location().url,
          lineNumber: msg.location().lineNumber,
          columnNumber: msg.location().columnNumber
        };

        // Try to get argument values (may fail for complex objects)
        try {
          const args = await Promise.all(
            msg.args().map(async (arg) => {
              try {
                return await arg.jsonValue();
              } catch {
                return arg.toString();
              }
            })
          );
          if (args.length > 0) {
            log.args = args;
          }
        } catch (error) {
          // Ignore errors getting args - not critical
        }

        // Add to ring buffer
        this.logs.push(log);
        if (this.logs.length > this.maxLogs) {
          this.logs.shift();
        }

        // Also push to artifact collector for timeline
        const artifactCollector = getArtifactCollector();
        if (artifactCollector) {
          artifactCollector.addConsoleLog({
            timestamp: log.ts,
            level: log.level,
            message: log.message,
            details: log.args
          });
        }

        // Log debug info for errors and warnings
        if (['error', 'warning'].includes(msg.type())) {
          this.logger.debug(`[Console ${msg.type()}] ${msg.text()}`, {
            url: log.url,
            line: log.lineNumber
          });
        }
      } catch (error) {
        this.logger.error('[ConsoleCollector] Failed to process console message', { error });
      }
    });

    // Also capture page errors
    page.on('pageerror', (error: Error) => {
      const log: ConsoleLog = {
        ts: new Date().toISOString(),
        level: 'error',
        message: error.message,
        args: [error.stack || error.toString()]
      };

      this.logs.push(log);
      if (this.logs.length > this.maxLogs) {
        this.logs.shift();
      }

      // Emit page error event
      if (this.eventEmitter) {
        this.eventEmitter.emit('log', {
          ts: log.ts,
          level: 'error',
          message: log.message,
          data: log.args,
          source: 'browser'
        });
      }

      // Also push to artifact collector for timeline
      const artifactCollector = getArtifactCollector();
      if (artifactCollector) {
        artifactCollector.addConsoleLog({
          timestamp: log.ts,
          level: 'error',
          message: error.message,
          details: [error.stack || error.toString()]
        });
      }

      this.logger.warn('[ConsoleCollector] Page error captured', {
        message: error.message
      });
    });

    this.logger.info('[ConsoleCollector] Console listeners set up');
  }

  getLogs(): ConsoleLog[] {
    return this.logs;
  }

  getNdjson(): string {
    return this.logs.map(log => JSON.stringify(log)).join('\n');
  }

  clear(): void {
    this.logs = [];
  }

  getLogCount(): number {
    return this.logs.length;
  }

  getLogsByLevel(level: string): ConsoleLog[] {
    return this.logs.filter(log => log.level === level);
  }
}
