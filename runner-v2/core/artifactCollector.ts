export interface TimelineEvent {
  stepId: string;
  type: string;
  status: "passed" | "failed" | "error";
  startTime: string;
  endTime: string;
  duration: number;
  description?: string;
  error?: string;
  screenshot?: {
    before?: string;
    after?: string;
  } | undefined;
  rrTime?: number; // Time relative to rrweb recording start
}

export interface TimelineEntry {
  type: 'step_start' | 'step_end' | 'console' | 'network';
  timestamp: string;
  frameNumber: number;
  data: any;
  rrTime?: number; // Time relative to rrweb recording start
}

export interface Timeline {
  runId: string;
  startTime: string;
  endTime: string;
  status: "passed" | "failed" | "error";
  events: TimelineEvent[];
  recordingStartTime?: number; // When rrweb recording started (milliseconds timestamp)
}

export class ArtifactCollector {
  private events: TimelineEvent[] = [];
  private startTime: string;
  private runId: string;
  private screenshots: Map<string, { before?: string; after?: string }> = new Map();
  private rrwebEvents: any[] = [];
  private timelineEntries: TimelineEntry[] = [];
  private frameCounter: number = 0;
  private currentStepId: string | null = null;
  private recordingStartTime?: number;

  constructor(runId: string) {
    this.runId = runId;
    this.startTime = new Date().toISOString();
  }

  addEvent(event: Omit<TimelineEvent, "screenshot">): void {
    const screenshot = this.screenshots.get(event.stepId);
    this.events.push({
      ...event,
      screenshot: screenshot || undefined,
    });

    // Track current step for console/network correlation
    this.currentStepId = event.stepId;

    // Add step start timeline entry
    this.timelineEntries.push({
      type: 'step_start',
      timestamp: event.startTime,
      frameNumber: this.frameCounter++,
      data: {
        stepId: event.stepId,
        type: event.type,
        description: event.description
      },
      ...(event.rrTime !== undefined && { rrTime: event.rrTime })
    });
  }

  addRrwebEvents(events: any[]): void {
    this.rrwebEvents.push(...events);
  }

  getRrwebEvents(): any[] {
    return this.rrwebEvents;
  }

  addConsoleLog(log: { timestamp: string; level: string; message: string; details?: any }): void {
    const entry: TimelineEntry = {
      type: 'console' as const,
      timestamp: log.timestamp, // Keep as string, backend will handle conversion
      frameNumber: this.frameCounter++,
      data: {
        stepId: this.currentStepId,
        level: log.level,
        message: log.message,
        args: log.details
      }
    };
    this.timelineEntries.push(entry);
    // Added console log to timeline
  }

  addNetworkEvent(event: { timestamp: string; method: string; url: string; status?: number; duration?: number; contentType?: string; size?: number; statusText?: string; requestHeaders?: any; responseHeaders?: any; requestBody?: string; responseText?: string }): void {
    const entry: TimelineEntry = {
      type: 'network' as const,
      timestamp: event.timestamp, // Keep as string, backend will handle conversion
      frameNumber: this.frameCounter++,
      data: {
        stepId: this.currentStepId,
        method: event.method,
        url: event.url,
        status: event.status || 0,
        statusText: event.statusText || '',
        duration: event.duration || 0,
        size: event.size || 0,
        contentType: event.contentType || '',
        requestHeaders: event.requestHeaders || {},
        responseHeaders: event.responseHeaders || {},
        requestBody: event.requestBody,
        responseText: event.responseText
      }
    };
    this.timelineEntries.push(entry);
    // Added network event to timeline
  }

  endStep(stepId: string): void {
    // Add step end timeline entry
    const step = this.events.find(e => e.stepId === stepId);
    if (step) {
      this.timelineEntries.push({
        type: 'step_end',
        timestamp: step.endTime,
        frameNumber: this.frameCounter++,
        data: {
          stepId: stepId,
          status: step.status
        },
        ...(step.rrTime !== undefined && { rrTime: step.rrTime })
      });
    }
  }

  addScreenshot(stepId: string, timing: "before" | "after", data: string): void {
    const existing = this.screenshots.get(stepId) || {};
    existing[timing] = data;
    this.screenshots.set(stepId, existing);
  }

  getTimeline(status: "passed" | "failed" | "error"): Timeline {
    return {
      runId: this.runId,
      startTime: this.startTime,
      endTime: new Date().toISOString(),
      status,
      events: this.events,
      ...(this.recordingStartTime !== undefined && { recordingStartTime: this.recordingStartTime })
    };
  }

  setRecordingStartTime(time: number): void {
    this.recordingStartTime = time;
  }

  getScreenshots(): Map<string, { before?: string; after?: string }> {
    return this.screenshots;
  }

  getTimelineWithEntries(): { runId: string; startTime: string; endTime: string; entries: TimelineEntry[] } {
    const sortedEntries = this.timelineEntries.sort((a, b) => a.frameNumber - b.frameNumber);

    // Getting timeline with entries

    return {
      runId: this.runId,
      startTime: this.startTime,
      endTime: new Date().toISOString(),
      entries: sortedEntries
    };
  }
}

// Global artifact collector instance
let artifactCollector: ArtifactCollector | null = null;

export function initArtifactCollector(runId: string): ArtifactCollector {
  artifactCollector = new ArtifactCollector(runId);
  return artifactCollector;
}

export function getArtifactCollector(): ArtifactCollector | null {
  return artifactCollector;
}

export function clearArtifactCollector(): void {
  artifactCollector = null;
}
