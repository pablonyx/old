import { RunnerMessage, RunnerResponse } from '../types';
import * as messages from '../messages';
import { z } from 'zod';

export abstract class RunnerMessageHandler {
  protected handlers = new Map<string, (message: any) => Promise<any>>();

  constructor() {
    this.registerHandlers();
  }

  protected abstract registerHandlers(): void;

  async handleMessage(message: RunnerMessage): Promise<RunnerResponse> {
    const handler = this.handlers.get(message.type);

    if (!handler) {
      return {
        id: message.id,
        type: 'error',
        timestamp: Date.now(),
        success: false,
        error: `Unknown message type: ${message.type}`,
      };
    }

    try {
      const result = await handler(message);
      return {
        id: message.id,
        type: `${message.type}Response`,
        timestamp: Date.now(),
        success: true,
        data: result,
      };
    } catch (error) {
      return {
        id: message.id,
        type: 'error',
        timestamp: Date.now(),
        success: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  // Validation helpers
  protected validateMessage<T>(schema: z.ZodSchema<T>, message: any): T {
    return schema.parse(message);
  }
}

// Base implementation for runner servers
export abstract class RunnerServer extends RunnerMessageHandler {
  protected abstract handleStartSession(message: messages.StartSession): Promise<messages.SessionStarted>;
  protected abstract handleEndSession(message: messages.EndSession): Promise<messages.SessionEnded>;
  protected abstract handleNavigate(message: messages.Navigate): Promise<messages.Navigated>;
  protected abstract handleClick(message: messages.Click): Promise<void>;
  protected abstract handleType(message: messages.Type): Promise<void>;
  protected abstract handleExecuteStep(message: messages.ExecuteStep): Promise<messages.StepResult>;
  // ... other abstract methods

  protected registerHandlers() {
    this.handlers.set('runner.startSession', (msg) => {
      const validated = this.validateMessage(messages.StartSessionSchema, msg);
      return this.handleStartSession(validated);
    });

    this.handlers.set('runner.endSession', (msg) => {
      const validated = this.validateMessage(messages.EndSessionSchema, msg);
      return this.handleEndSession(validated);
    });

    this.handlers.set('runner.navigate', (msg) => {
      const validated = this.validateMessage(messages.NavigateSchema, msg);
      return this.handleNavigate(validated);
    });

    this.handlers.set('runner.click', (msg) => {
      const validated = this.validateMessage(messages.ClickSchema, msg);
      return this.handleClick(validated);
    });

    this.handlers.set('runner.type', (msg) => {
      const validated = this.validateMessage(messages.TypeSchema, msg);
      return this.handleType(validated);
    });

    this.handlers.set('runner.executeStep', (msg) => {
      const validated = this.validateMessage(messages.ExecuteStepSchema, msg);
      return this.handleExecuteStep(validated);
    });

    // Register all other handlers...
  }
}
