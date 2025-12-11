// Core types for the runner protocol

export interface RunnerMessage {
  id: string;  // Unique message ID for request/response matching
  type: string;
  timestamp: number;
  sessionId?: string;
  [key: string]: any;
}

export interface RunnerResponse {
  id: string;  // Matches request ID
  type: string;
  timestamp: number;
  success: boolean;
  error?: string;
  data?: any;
}

export interface RunnerCapabilities {
  version: string;
  features: {
    location: boolean;
    fileUpload: boolean;
    multiTab: boolean;
    networkThrottle: boolean;
    authentication: boolean;
    recording: boolean;
    [key: string]: boolean;
  };
}

export interface RunnerContext {
  sessionId: string;
  capabilities: RunnerCapabilities;
  variables: Record<string, any>;
}

export interface StepResult {
  status: 'passed' | 'failed' | 'error' | 'skipped';
  error?: string;
  errorDetails?: any;
  storedVars?: Record<string, any>;
  timing?: {
    start: number;
    end: number;
  };
  screenshot?: {
    before?: string;
    after?: string;
    error?: string;
  };
}
