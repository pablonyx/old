import type { CommandPayload, RunResult } from "../core/protocol.js";
import type { RunnerContext } from "../core/context.js";

export const verb = "JS_ASSERT";

interface JSAssertArgs {
  expression: string;
  errorMessage?: string;
  timeout?: number;
  waitForExpression?: boolean;
}

export async function execute(cmd: CommandPayload, ctx: RunnerContext): Promise<RunResult> {
  const args = cmd.args as unknown as JSAssertArgs;

  try {
    // Validate expression
    if (!args.expression || typeof args.expression !== "string") {
      throw new Error("expression is required and must be a string");
    }

    const timeout = args.timeout || 5000;
    const waitForExpression = args.waitForExpression !== false; // Default true
    const errorMessage = args.errorMessage || `Assertion failed: ${args.expression}`;

    // Interpolate variables in expression
    const expression = ctx.interpolateString(args.expression, {});

    // Helper function to evaluate expression
    const evaluateExpression = async (): Promise<{ result: boolean; error?: string }> => {
      try {
        const result = await ctx.page.evaluate((expr) => {
          try {
            // Create a safe evaluation context
            // This prevents direct access to window properties unless explicitly referenced
            const func = new Function(
              'document', 'window', 'location', 'navigator',
              `"use strict"; return (${expr});`
            );
            const value = func(document, window, location, navigator);

            // Convert result to boolean
            return !!value;
          } catch (error) {
            throw new Error(`Evaluation error: ${error}`);
          }
        }, expression);

        return { result };
      } catch (error) {
        return {
          result: false,
          error: error instanceof Error ? error.message : String(error)
        };
      }
    };

    let finalResult: { result: boolean; error?: string };
    let elapsedTime = 0;

    if (waitForExpression) {
      // Wait for expression to become true
      const startTime = Date.now();

      while (true) {
        finalResult = await evaluateExpression();

        if (finalResult.result || finalResult.error) {
          elapsedTime = Date.now() - startTime;
          break;
        }

        if (Date.now() - startTime >= timeout) {
          elapsedTime = Date.now() - startTime;
          finalResult = {
            result: false,
            error: `Timeout after ${timeout}ms waiting for expression to become true`
          };
          break;
        }

        // Wait a bit before retrying
        await ctx.page.waitForTimeout(100);
      }
    } else {
      // Evaluate once
      finalResult = await evaluateExpression();
    }

    // Check if there was an evaluation error
    if (finalResult.error) {
      return {
        id: cmd.id,
        verb: cmd.verb,
        status: "error",
        error: finalResult.error,
        store: {
          expression,
          evaluationError: true,
        },
      };
    }

    // Check if assertion passed
    if (!finalResult.result) {
      return {
        id: cmd.id,
        verb: cmd.verb,
        status: "error",
        error: errorMessage,
        store: {
          expression,
          result: false,
          waitTime: elapsedTime,
        },
      };
    }

    // Log successful assertion
    ctx.logger.info("JS assertion passed", {
      expression,
      waitTime: elapsedTime,
    });

    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "passed",
      store: {
        expression,
        result: true,
        waitTime: elapsedTime,
      },
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    ctx.logger.error("JS_ASSERT failed", { error: errorMessage, args });

    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "error",
      error: errorMessage,
    };
  }
}
