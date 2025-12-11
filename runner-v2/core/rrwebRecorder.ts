import type { Page } from "playwright";
import type { Logger } from "./context.js";

interface RrwebEvent {
  type: number;
  data: any;
  timestamp: number;
}

export class RrwebRecorder {
  private events: RrwebEvent[] = [];
  private isRecording = false;
  // Currently unused, but kept for future rrweb integration
  // @ts-ignore
  private page: Page;
  private logger: Logger;
  private collectionInterval?: NodeJS.Timeout;
  private recordingStartTime: number = 0;

  // rrweb CDN URL - same as runner v1
  private static readonly RRWEB_SRC =
    process.env['RRWEB_SRC'] ||
    'https://cdn.jsdelivr.net/npm/rrweb@2.0.0-alpha.11/dist/rrweb.min.js';

  constructor(page: Page, logger: Logger) {
    this.page = page;
    this.logger = logger;
  }

  async inject(): Promise<void> {
    try {
      // Check if already injected
      const isInjected = await this.page.evaluate(() => {
        return typeof (window as any).rrweb !== 'undefined';
      });

      if (isInjected) {
        this.logger.info('[RrwebRecorder] rrweb already injected');
        return;
      }

      this.logger.info('[RrwebRecorder] Injecting rrweb script');

      // Inject rrweb script
      await this.page.evaluate((rrwebSrc) => {
        return new Promise<void>((resolve, reject) => {
          const script = document.createElement('script') as HTMLScriptElement;
          script.src = rrwebSrc;
          script.onload = () => {
            // rrweb script loaded
            resolve();
          };
          script.onerror = () => {
            console.error('[RrwebRecorder] Failed to load rrweb script');
            reject(new Error('Failed to load rrweb script'));
          };
          (document.head || document.documentElement).appendChild(script);
        });
      }, RrwebRecorder.RRWEB_SRC);

      this.logger.info('[RrwebRecorder] rrweb script injected successfully');
    } catch (error) {
      this.logger.error('[RrwebRecorder] Failed to inject rrweb', { error });
      throw error;
    }
  }

  async startRecording(clearEvents: boolean = true): Promise<void> {
    if (this.isRecording) {
      this.logger.warn('[RrwebRecorder] Recording already in progress');
      return;
    }

    try {
      await this.inject();

      // Clear previous events only if requested (not during navigation)
      if (clearEvents) {
        this.events = [];
      }

      // Start recording
      await this.page.evaluate(() => {
        const win = window as any;

        // Initialize events array if not exists
        if (!win.__rrwebEvents) {
          win.__rrwebEvents = [];
        }

        // Start recording
        win.__rrwebStop = win.rrweb.record({
          emit: (event: any) => {
            win.__rrwebEvents.push(event);
          },
          checkoutEveryNms: 10 * 1000, // Take a full snapshot every 10 seconds
          checkoutEveryNth: 200, // Take a full snapshot every 200 events
          checkout: true, // Force a full snapshot immediately
          maskAllInputs: false,
          recordCanvas: true,
          inlineStylesheet: true,
          // Capture all mutation types
          blockClass: 'rr-block',
          blockSelector: null,
          ignoreClass: 'rr-ignore',
          maskTextClass: 'rr-mask',
          maskTextSelector: null,
          maskAllText: false,
          maskInputOptions: { password: true },
          slimDOMOptions: {},
          sampling: {
            mousemove: false,
            mouseInteraction: true,
            scroll: 150,
            media: 800,
            input: 'last'
          },
          recordCrossOriginIframes: false,
          recordAfter: 'DOMContentLoaded',
          packFn: undefined,
          mousemoveWait: 50,
          hooks: {}
        });

        // Started recording
      });

      // Start periodic collection of events to prevent loss on navigation
      this.startPeriodicCollection();

      this.isRecording = true;
      this.recordingStartTime = Date.now();
      this.logger.info('[RrwebRecorder] Recording started', {
        recordingStartTime: this.recordingStartTime,
        recordingStartTimeISO: new Date(this.recordingStartTime).toISOString()
      });

      // Do an initial collection after a short delay to capture the initial DOM snapshot
      setTimeout(async () => {
        try {
          await this.collectEvents();
          this.logger.info('[RrwebRecorder] Initial collection completed');
        } catch (error) {
          this.logger.error('[RrwebRecorder] Initial collection failed', { error });
        }
      }, 100);
    } catch (error) {
      this.logger.error('[RrwebRecorder] Failed to start recording', { error });
      throw error;
    }
  }

  private startPeriodicCollection(): void {
    // Only start collection if actually recording
    if (!this.isRecording) {
      this.logger.info('[RrwebRecorder] Skipping periodic collection - not recording');
      return;
    }

    // Collect events every 500ms to prevent loss on navigation
    this.logger.info('[RrwebRecorder] Starting periodic collection');
    let collectionCount = 0;
    this.collectionInterval = setInterval(async () => {
      collectionCount++;
      this.logger.debug(`[RrwebRecorder] Periodic collection tick #${collectionCount}, isRecording: ${this.isRecording}`);

      // Stop interval if recording has stopped
      if (!this.isRecording) {
        this.logger.info('[RrwebRecorder] Stopping periodic collection - recording stopped');
        this.stopPeriodicCollection();
        return;
      }

      try {
        await this.collectEvents();
      } catch (error) {
        // Page might be navigating, ignore errors
        this.logger.info('[RrwebRecorder] Error collecting events (might be navigating)', { error });
      }
    }, 500);
  }

  private async collectEvents(): Promise<void> {
    try {
      const newEvents = await this.page.evaluate(() => {
        const win = window as any;
        const events = win.__rrwebEvents || [];
        // Clear the array after collecting
        win.__rrwebEvents = [];
        return events;
      });

      if (newEvents.length > 0) {
        this.events.push(...newEvents);
        this.logger.info(`[RrwebRecorder] Collected ${newEvents.length} events, total: ${this.events.length}`);

        // Also push to artifact collector for persistence
        const { getArtifactCollector } = await import("./artifactCollector.js");
        const artifactCollector = getArtifactCollector();
        if (artifactCollector) {
          artifactCollector.addRrwebEvents(newEvents);
          this.logger.info(`[RrwebRecorder] Pushed ${newEvents.length} events to artifact collector`);
        }
      }
    } catch (error) {
      // Ignore errors during collection (page might be navigating)
      this.logger.debug(`[RrwebRecorder] Error during collection (likely navigating): ${error}`);
    }
  }

  private stopPeriodicCollection(): void {
    if (this.collectionInterval) {
      clearInterval(this.collectionInterval);
      delete this.collectionInterval;
      this.logger.info('[RrwebRecorder] Stopped periodic collection');
    }
  }

  async stopRecording(): Promise<void> {
    if (!this.isRecording) {
      this.logger.warn('[RrwebRecorder] No recording in progress');
      return;
    }

    try {
      // Stop periodic collection
      this.stopPeriodicCollection();

      // Collect any remaining events
      await this.collectEvents();
      // Stop recording in the page
      await this.page.evaluate(() => {
        const win = window as any;

        // Stop recording
        if (win.__rrwebStop && typeof win.__rrwebStop === 'function') {
          win.__rrwebStop();
          win.__rrwebStop = null;
        }

        // Stopped recording
      });

      this.isRecording = false;

      this.logger.info(`[RrwebRecorder] Recording stopped, total events: ${this.events.length}`);
    } catch (error) {
      this.logger.error('[RrwebRecorder] Failed to stop recording', { error });
      // Don't throw - we may be in a navigation scenario where context is gone
      this.isRecording = false;
    }
  }

  getEvents(): RrwebEvent[] {
    return this.events;
  }

  clearEvents(): void {
    this.events = [];
  }

  isActive(): boolean {
    return this.isRecording;
  }

  getRecordingStartTime(): number {
    return this.recordingStartTime;
  }

  async addStepMarker(stepId: string, phase: 'start' | 'end', status?: string): Promise<void> {
    if (!this.isRecording) {
      return;
    }

    try {
      const markerData = { stepId, phase, status: status || undefined };
      await this.page.evaluate((data) => {
        const win = window as any;
        if (win.rrweb && win.rrweb.addCustomEvent) {
          win.rrweb.addCustomEvent('keystone-step', {
            phase: data.phase,
            id: data.stepId,
            status: data.status,
            timestamp: Date.now()
          });
          // Added step marker
        }
      }, markerData);
    } catch (error) {
      // Ignore errors - page might be navigating
      this.logger.debug(`[RrwebRecorder] Failed to add step marker: ${error}`);
    }
  }
}
