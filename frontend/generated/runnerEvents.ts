// AUTO-GENERATED - do not edit
/* eslint-disable */

/**
 * Log event emitted by the runner
 */
export interface RunnerLog {
  event: 'log';
  level: string;
  message: string;
  ts: string;
  data?: any;
}

/**
 * Network event emitted by the runner
 */
export interface RunnerNetwork {
  event: 'network';
  phase: 'request' | 'response' | 'failed';
  url: string;
  method: string;
  status?: number;
  contentType?: string;
  error?: string;
  ts: string;
}

/**
 * Command execution result emitted by the runner
 */
export interface RunResult {
  event: 'command_status';
  actionId: string;
  status: 'passed' | 'error' | 'unknown_command';
  error?: string;
  store?: Record<string, string>;
  stored_vars?: Record<string, string>;
}

/**
 * Frame event emitted by the runner (video capture)
 */
export interface RunnerFrame {
  event: 'frame';
  data: string;  // base64 encoded image
  metadata?: {
    timestamp: number;
    width: number;
    height: number;
  };
}

/**
 * Union type of all runner events
 */
export type RunnerEvent = RunnerLog | RunnerNetwork | RunResult | RunnerFrame;
