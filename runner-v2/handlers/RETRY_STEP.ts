import type { CommandPayload, RunResult } from "../core/protocol.js";
import type { RunnerContext } from "../core/context.js";
import { dispatch } from "../core/dispatcher.js";
import type { HandlerRegistry } from "../core/dispatcher.js";
import { metrics } from "../core/metrics.js";

export const verb = "RETRY_STEP";

interface RetryStepArgs {
  stepId?: string; // If not provided, retry the last failed step
}

export async function execute(
  cmd: CommandPayload,
  ctx: RunnerContext & { registry?: HandlerRegistry }
): Promise<RunResult> {
  const args = cmd.args as RetryStepArgs;

  try {
    // Get the step repository stats to find the last failed step
    const stats = await ctx.stepRepo.stats();
    if (stats.failed === 0) {
      return {
        id: cmd.id,
        verb: cmd.verb,
        status: "error",
        error: "No failed steps to retry",
      };
    }

    // Get all steps to find the one to retry
    const steps = await ctx.stepRepo.toJSON();
    let stepToRetry: typeof steps[0] | undefined;

    if (args.stepId) {
      // Find specific step by ID
      stepToRetry = steps.find(s => s.command.id === args.stepId && s.result.status === "error");
      if (!stepToRetry) {
        return {
          id: cmd.id,
          verb: cmd.verb,
          status: "error",
          error: `Failed step with ID ${args.stepId} not found`,
        };
      }
    } else {
      // Find the last failed step
      for (let i = steps.length - 1; i >= 0; i--) {
        if (steps[i]?.result?.status === "error") {
          stepToRetry = steps[i];
          break;
        }
      }
    }

    if (!stepToRetry) {
      return {
        id: cmd.id,
        verb: cmd.verb,
        status: "error",
        error: "No failed step found to retry",
      };
    }

    // Prepare the command for retry with retry attempt tracking
    const previousRetryAttempt = (stepToRetry.command.args?.['retryAttempt'] as number) || 0;
    const currentRetryAttempt = previousRetryAttempt + 1;

    const retryCommand: CommandPayload = {
      ...stepToRetry.command,
      args: {
        ...stepToRetry.command.args,
        retryAttempt: currentRetryAttempt,
        originalStepId: stepToRetry.command.id,
      },
    };

    ctx.logger.info(`Retrying step ${retryCommand.id} (attempt ${currentRetryAttempt})`, {
      verb: retryCommand.verb,
      args: retryCommand.args,
    });

    // Check if we have access to the handler registry
    if (!ctx.registry) {
      return {
        id: cmd.id,
        verb: cmd.verb,
        status: "error",
        error: "Handler registry not available in context",
      };
    }

    // Dispatch the retry command
    const retryResult = await dispatch(retryCommand, ctx, ctx.registry);

    // Record retry metrics
    metrics.recordRetryAttempt(
      retryCommand.id,
      currentRetryAttempt,
      retryResult.status === "passed"
    );

    // Log retry outcome
    ctx.logger.info(`Retry ${retryResult.status === "passed" ? "succeeded" : "failed"}`, {
      stepId: retryCommand.id,
      attempt: currentRetryAttempt,
      status: retryResult.status,
    });

    // Return success for the RETRY_STEP command itself
    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "passed",
      store: {
        retriedStepId: retryCommand.id,
        retryStatus: retryResult.status,
        retryAttempt: currentRetryAttempt,
      },
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    ctx.logger.error("RETRY_STEP failed", { error: errorMessage });

    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "error",
      error: errorMessage,
    };
  }
}
