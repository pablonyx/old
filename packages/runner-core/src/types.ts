export interface RunnerConfig {
  mode: 'cloud' | 'local';
  uploadArtifacts?: boolean;
  backendUrl?: string;
  authKey?: string;
  onFrameCapture?: (frame: Buffer, metadata?: any) => void;
  s3Config?: {
    bucket: string;
    region: string;
  };
}

export interface Command {
  id: string;
  type: string;
  description?: string;
  [key: string]: any;
}

export interface CommandResponse {
  id?: string;
  actionId?: string;
  status: 'passed' | 'failed' | 'error' | 'completed' | 'unknown_command';
  error?: string;
  errorDetails?: {
    type: string;
    message: string;
    context?: any;
    timestamp: string;
    url: string;
    step: {
      id: string;
      type: string;
      description: string;
    };
    errorId?: string;
    expected?: any;
    actual?: any;
  };
  stored_vars?: Record<string, any>;
  timing?: {
    start: number;
    end?: number;
    duration?: number;
    status?: string;
  };
}

export interface WebSocketShim {
  send: (data: string) => void;
  on: (event: string, handler: (data: any) => void) => void;
  addEventListener: (event: string, handler: (data: any) => void) => void;
  removeEventListener: (event: string, handler: (data: any) => void) => void;
}

export interface Context {
  browser: any;
  page: any;
  cdp: any;
  log: (level: string, message: string, data?: any) => void;
  vars: Record<string, any>;
  initialUrl: string;
  baseUrl: string;
  frameCapture: {
    frames: any[];
    startTime: number | null;
    currentStepId: string | null;
    addFrame: (data: string, metadata?: any) => void;
    setCurrentStep: (stepId: string | null) => void;
    getFrameManifest: () => any;
  };
  wsSend: (data: string) => void;
  backend: {
    aiAssert: (params: any) => Promise<any>;
  };
  recording: {
    screenshots: Map<string, any>;
    timings: Map<string, any>;
    screenshotInProgress: boolean;
    captureScreenshot: (stepId: string, timing: string) => Promise<string | null>;
    recordStepStart: (stepId: string) => void;
    recordStepEnd: (stepId: string, status: string) => void;
  };
  artefacts: {
    logs: any[];
    network: any[];
    screenshots: Map<string, any>;
    timings: Map<string, any>;
    frames: any[];
    getLogsNdjson: () => string;
    getNetworkNdjson: () => string;
    getFrameManifest: () => any;
    getTimelineData: () => any[];
    getHarData: () => any;
    getScreenshots: () => Record<string, any>;
    getManifest: (runId: string) => any;
  };
  createErrorResponse: (cmd: Command, errorType: string, message: string, context?: any) => CommandResponse;
  createFailureResponse: (cmd: Command, expectedValue: any, actualValue: any, context?: any) => CommandResponse;
  captureErrorScreenshot: (cmd: Command, error: any) => Promise<string | null>;
  getHandler?: (handlerName: string) => any;
  finish?: (shouldExit?: boolean) => Promise<void>;
}

export type Handler = (cmd: Command, ctx: Context) => Promise<CommandResponse>;

export interface SessionOptions {
  browserWSEndpoint: string;
  ws: WebSocketShim;
  config?: RunnerConfig;
  onSessionComplete?: () => Promise<void>;
  onSessionIdUpdate?: (sessionId: string) => void;
}
