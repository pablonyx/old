import { PageContext } from '../browser/PageContext';
import { StepResult, StepResultBuilder } from './StepResult';
import * as handlers from './handlers';

export interface Step {
  id?: string;
  type: string;
  payload?: any;
  description?: string;
  [key: string]: any;
}

export interface StepHandler {
  command: string;
  handler: (step: any, context: PageContext) => Promise<StepResult>;
}

export class StepExecutor {
  private handlers = new Map<string, StepHandler['handler']>();

  constructor(private context: PageContext) {
    this.registerHandlers();
  }

  private registerHandlers(): void {
    // Register all built-in handlers
    Object.values(handlers).forEach((handler: any) => {
      if (handler.command && handler.handler) {
        this.handlers.set(handler.command, handler.handler);
      }
    });
  }

  async execute(step: Step): Promise<StepResult> {
    const startTime = Date.now();
    const stepId = step.id || crypto.randomUUID();

    try {
      // Find handler
      const handler = this.handlers.get(step.type);
      if (!handler) {
        return StepResultBuilder.error(
          stepId,
          'unknown_command',
          `Unknown step type: ${step.type}`
        );
      }

      // Merge step properties for backwards compatibility
      const stepWithPayload = {
        ...step,
        ...step.payload,
        id: stepId,
      };

      // Execute handler
      const result = await handler(stepWithPayload, this.context);

      // Add timing
      return {
        ...result,
        timing: {
          start: startTime,
          end: Date.now(),
        },
      };
    } catch (error) {
      return StepResultBuilder.error(
        stepId,
        'execution_error',
        error instanceof Error ? error.message : String(error),
        {
          stepType: step.type,
          url: this.context.getUrl(),
        }
      );
    }
  }

  registerCustomHandler(command: string, handler: StepHandler['handler']): void {
    this.handlers.set(command, handler);
  }

  getRegisteredCommands(): string[] {
    return Array.from(this.handlers.keys());
  }
}
