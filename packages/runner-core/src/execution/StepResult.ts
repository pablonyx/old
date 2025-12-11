export interface StepResult {
  id: string;
  actionId: string;
  status: 'passed' | 'failed' | 'error' | 'skipped';
  error?: string;
  errorDetails?: {
    type: string;
    message: string;
    url?: string;
    selector?: string;
    screenshot?: string;
    suggestion?: string;
    [key: string]: any;
  };
  elementInfo?: any;
  storedVars?: Record<string, any>;
  timing?: {
    start: number;
    end: number;
  };
  usedFallback?: boolean;
  selectorType?: string;
  actualSelector?: string;
  [key: string]: any;
}

export class StepResultBuilder {
  static success(id: string, data?: any): StepResult {
    return {
      id,
      actionId: id,
      status: 'passed',
      ...data,
    };
  }

  static error(
    id: string,
    errorType: string,
    message: string,
    details?: any
  ): StepResult {
    return {
      id,
      actionId: id,
      status: 'error',
      error: message,
      errorDetails: {
        type: errorType,
        message,
        ...details,
      },
    };
  }

  static failed(
    id: string,
    message: string,
    details?: any
  ): StepResult {
    return {
      id,
      actionId: id,
      status: 'failed',
      error: message,
      errorDetails: details,
    };
  }
}
