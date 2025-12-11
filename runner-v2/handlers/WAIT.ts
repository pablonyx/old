import type { CommandPayload, RunResult } from "../core/protocol.js";
import type { RunnerContext } from "../core/context.js";
import { createLLMClient, type LLMClient, type WaitEvaluationResult, type WaitEvaluationParams } from "../core/llmClient.js";

export const verb = "WAIT";

interface WaitArgs {
  waitMode?: 'fixed' | 'ai' | 'text';
  fixedDuration?: number;
  maxTimeout?: number;
  condition?: string;

  // Text mode fields
  targetText?: string;
  caseSensitive?: boolean;
  partialMatch?: boolean;

  reason?: string;
}

export async function execute(cmd: CommandPayload, ctx: RunnerContext): Promise<RunResult> {
  const args = cmd.args as unknown as WaitArgs;

  ctx.logger.info("[WAIT] Starting execution", {
    id: cmd.id,
    verb: cmd.verb,
    args: JSON.stringify(args),
    timestamp: new Date().toISOString(),
    stackTrace: new Error().stack
  });

  try {
    let waitMode = args.waitMode || 'fixed';
    let fixedDuration = args.fixedDuration || 1000;
    const maxTimeout = args.maxTimeout || 30000;

    ctx.logger.info("[WAIT] Mode determined", {
      waitMode,
      condition: args.condition,
      hasCondition: !!args.condition,
      willUseAI: waitMode === 'ai' && !!args.condition
    });

    // Check if AI-based waiting is requested
    if (waitMode === 'ai' && args.condition) {
      const llm = createLLMClient();
      ctx.logger.info("[WAIT] AI mode check", {
        hasLLM: !!llm,
        llmType: llm ? 'available' : 'unavailable'
      });

      if (!llm) {
        ctx.logger.warn("AI wait requested but LLM client unavailable, falling back to time-based wait");
        waitMode = 'fixed';
        fixedDuration = maxTimeout || 30000;
      } else {
        ctx.logger.info("[WAIT] Executing AI wait", {
          maxTimeout: maxTimeout,
          condition: args.condition
        });
        const aiArgs = {
          ...args,
          maxTimeout: maxTimeout
        };
        const result = await executeAIWait(cmd, ctx, llm, aiArgs);
        ctx.logger.info("[WAIT] AI wait completed", {
          id: cmd.id,
          status: result.status,
          error: result.error,
          totalWaitTime: result.store?.['totalWaitTime'],
          resultId: result.id
        });
        ctx.logger.info("[WAIT] Returning AI wait result to dispatcher", {
          cmdId: cmd.id,
          resultId: result.id,
          status: result.status
        });
        return result;
      }
    }

    // Check if text-based waiting is requested
    if (waitMode === 'text') {
      if (!args.targetText) {
        return {
          id: cmd.id,
          verb: cmd.verb,
          status: "error",
          error: "Text wait mode requires targetText to be specified"
        };
      }

      ctx.logger.info("[WAIT] Executing text wait", {
        targetText: args.targetText,
        maxTimeout: maxTimeout || 30000,
        caseSensitive: args.caseSensitive,
        partialMatch: args.partialMatch
      });

      const result = await executeTextWait(cmd, ctx, args);
      ctx.logger.info("[WAIT] Text wait completed", {
        id: cmd.id,
        status: result.status,
        totalWaitTime: result.store?.['totalWaitTime']
      });

      return result;
    }

    // Fixed wait mode
    ctx.logger.info("[WAIT] Using fixed wait mode", {
      fixedDuration
    });

    const duration = fixedDuration;

    // Validate duration
    if (typeof duration !== "number" || duration < 0) {
      throw new Error("duration must be a positive number");
    }

    // Cap maximum wait time at 30 seconds
    const maxWait = 30000;
    const actualDuration = Math.min(duration, maxWait);

    if (actualDuration !== duration) {
      ctx.logger.warn("Wait duration capped at 30 seconds", {
        requested: duration,
        actual: actualDuration
      });
    }

    // Log the wait reason if provided
    if (args.reason) {
      ctx.logger.info(`Waiting: ${args.reason}`, { duration: actualDuration });
    } else {
      ctx.logger.info(`Fixed wait`, { duration: actualDuration });
    }

    // Perform the wait
    await ctx.page.waitForTimeout(actualDuration);

    const result = {
      id: cmd.id,
      verb: cmd.verb,
      status: "passed" as const,
      store: {
        waitedDuration: actualDuration,
        waitMode: waitMode,
        fixedDuration: waitMode === 'fixed' ? actualDuration : undefined,
        reason: args.reason,
        // Include legacy fields for backward compatibility
        duration: actualDuration,
        useAi: false,
        condition: args.condition,
      },
    };

    ctx.logger.info("[WAIT] Fixed wait completed", {
      id: cmd.id,
      actualDuration,
      result: JSON.stringify(result),
      resultId: result.id
    });

    ctx.logger.info("[WAIT] Returning fixed wait result to dispatcher", {
      cmdId: cmd.id,
      resultId: result.id,
      status: result.status
    });

    return result;
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    ctx.logger.error("WAIT failed", { error: errorMessage, args });

    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "error",
      error: errorMessage,
    };
  }
}

async function executeTextWait(
  cmd: CommandPayload,
  ctx: RunnerContext,
  args: WaitArgs
): Promise<RunResult> {
  const startTime = Date.now();
  const maxDuration = args.maxTimeout || 30000;
  const checkInterval = 100; // Check every 100ms
  const targetText = args.targetText || '';
  const caseSensitive = args.caseSensitive === true;
  const partialMatch = args.partialMatch !== false; // Default true

  ctx.logger.info(`[TEXT_WAIT] Starting text wait for: "${targetText}"`, {
    maxDuration,
    caseSensitive,
    partialMatch,
    cmdId: cmd.id
  });

  let iteration = 0;

  while (true) {
    iteration++;
    const elapsedTime = Date.now() - startTime;

    // Check timeout first
    if (elapsedTime >= maxDuration) {
      ctx.logger.warn("[TEXT_WAIT] Text wait timed out", {
        targetText,
        elapsedTime,
        iterations: iteration
      });

      return {
        id: cmd.id,
        verb: cmd.verb,
        status: "error",
        error: `Text "${targetText}" not found within ${maxDuration}ms`,
        store: {
          totalWaitTime: elapsedTime,
          iterations: iteration,
          timedOut: true
        }
      };
    }

    try {
      // Get all text content from the page
      const pageText = await ctx.page.textContent('body') || '';

      // Prepare text for comparison
      const searchText = caseSensitive ? pageText : pageText.toLowerCase();
      const searchTarget = caseSensitive ? targetText : targetText.toLowerCase();

      // Check if text is found
      const found = partialMatch
        ? searchText.includes(searchTarget)
        : searchText.trim() === searchTarget.trim();

      if (found) {
        ctx.logger.info("[TEXT_WAIT] Target text found!", {
          targetText,
          totalWaitTime: elapsedTime,
          iterations: iteration
        });

        return {
          id: cmd.id,
          verb: cmd.verb,
          status: "passed",
          store: {
            totalWaitTime: elapsedTime,
            iterations: iteration,
            foundText: true
          }
        };
      }

      // Log periodically to show we're still checking
      if (iteration % 10 === 0) { // Every second
        ctx.logger.debug("[TEXT_WAIT] Still waiting for text", {
          targetText,
          elapsedTime,
          iteration
        });
      }

    } catch (error) {
      ctx.logger.error("[TEXT_WAIT] Error checking page text", {
        error: error instanceof Error ? error.message : String(error)
      });
    }

    // Wait before next check
    await ctx.page.waitForTimeout(checkInterval);
  }
}

async function executeAIWait(
  cmd: CommandPayload,
  ctx: RunnerContext,
  llm: LLMClient,
  args: WaitArgs
): Promise<RunResult> {
  const maxDuration = args.maxTimeout || 30000;
  const startTime = Date.now();
  const evaluations: WaitEvaluationResult[] = [];
  let iteration = 0;

  ctx.logger.info(`[AI_WAIT] Starting AI wait for condition: "${args.condition}"`, {
    maxDuration,
    cmdId: cmd.id,
    startTime,
    argsMaxTimeout: args.maxTimeout,
    argsKeys: Object.keys(args)
  });

  // Log AI wait start details
  ctx.logger.info("[AI_WAIT] Starting AI wait loop", {
    cmdId: cmd.id,
    maxDuration,
    condition: args.condition,
    startTime: new Date(startTime).toISOString()
  });

  // Emit initial event
  emitWaitStatusEvent(ctx, {
    stepId: cmd.id,
    iteration: 0,
    elapsedTime: 0,
    conditionMet: false,
    suggestedWaitMs: 0,
    reasoning: "Starting AI wait evaluation",
    observations: [],
    confidence: 0
  });

  while (true) {
    iteration++;
    const elapsedTime = Date.now() - startTime;

    ctx.logger.info(`[AI_WAIT] Starting iteration ${iteration}`, {
      elapsedTime,
      maxDuration,
      remainingTime: maxDuration - elapsedTime
    });

    // Check timeout
    if (elapsedTime >= maxDuration) {
      ctx.logger.warn("[AI_WAIT] AI wait timed out", {
        elapsedTime,
        maxDuration,
        iterations: iteration
      });
      return {
        id: cmd.id,
        verb: cmd.verb,
        status: "error",
        error: `Wait condition not met within ${maxDuration}ms: ${args.condition}`,
        store: {
          totalWaitTime: elapsedTime,
          iterations: iteration,
          evaluations: evaluations.map(e => e.reasoning),
          timedOut: true
        }
      };
    }

    // Capture page state
    const pageContent = await capturePageContent(ctx);

    // Take screenshot for visual analysis
    let screenshot: string | undefined;
    try {
      const screenshotBuffer = await ctx.page.screenshot({
        fullPage: false
      });
      screenshot = screenshotBuffer.toString('base64');
    } catch (e) {
      ctx.logger.warn("Failed to capture screenshot for AI wait", { error: e });
    }

    // Get recent steps for context
    const recentSteps = await getRecentSteps(ctx, 5);

    // Evaluate with AI
    const evaluationParams: WaitEvaluationParams = {
      condition: args.condition!,
      pageContent,
      recentSteps,
      elapsedTime,
      previousEvaluations: evaluations
    };

    if (screenshot) {
      evaluationParams.screenshot = screenshot;
    }

    const evaluation = await llm.evaluateWaitCondition(evaluationParams);

    // Log and emit the evaluation
    ctx.logger.info(`AI Wait Evaluation #${iteration}`, {
      conditionMet: evaluation.conditionMet,
      suggestedWait: evaluation.suggestedWaitMs,
      confidence: evaluation.confidence,
      reasoning: evaluation.reasoning
    });

    // Emit event for real-time UI updates
    emitWaitStatusEvent(ctx, {
      stepId: cmd.id,
      iteration,
      elapsedTime,
      ...evaluation
    });

    evaluations.push(evaluation);

    // Check if condition is met
    if (evaluation.conditionMet) {
      ctx.logger.info("[AI_WAIT] AI wait condition met", {
        totalWaitTime: elapsedTime,
        iterations: iteration,
        confidence: evaluation.confidence,
        cmdId: cmd.id,
        conditionMet: true,
        finalEvaluation: evaluation
      });

      const result = {
        id: cmd.id,
        verb: cmd.verb,
        status: "passed" as const,
        store: {
          totalWaitTime: elapsedTime,
          iterations: iteration,
          finalReasoning: evaluation.reasoning,
          confidence: evaluation.confidence,
          condition: args.condition,
          // Add legacy fields for compatibility
          waitedDuration: elapsedTime,
          waitMode: 'ai',
          useAi: true,
          duration: elapsedTime
        }
      };

      ctx.logger.info("[AI_WAIT] Returning success result", {
        cmdId: cmd.id,
        result: JSON.stringify(result)
      });

      return result;
    }

    // Wait for suggested time, but respect the maximum duration
    const remainingTime = maxDuration - elapsedTime;
    const actualWaitTime = Math.min(evaluation.suggestedWaitMs, remainingTime);

    if (actualWaitTime <= 0) {
      ctx.logger.info("No time left to wait, timeout imminent");
      continue; // Will hit timeout check on next iteration
    }

    ctx.logger.info(`Waiting ${actualWaitTime}ms before next check (suggested: ${evaluation.suggestedWaitMs}ms, remaining: ${remainingTime}ms)`);
    await ctx.page.waitForTimeout(actualWaitTime);
  }
}

async function capturePageContent(ctx: RunnerContext): Promise<string> {
  try {
    return await ctx.page.evaluate(() => {
      const getText = (el: Element): string => {
        const text = el.textContent?.trim() || '';
        return text.substring(0, 200); // Limit text length
      };

      // Get visible text and key elements
      const selectors = [
        'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
        'button', 'a',
        '[role="status"]', '[aria-live]', '[aria-busy="true"]',
        '.loading', '.spinner', '.progress', '.skeleton',
        '.error', '.success', '.alert', '.notification',
        'input', 'textarea', 'select',
        '[data-loading]', '[data-status]'
      ];

      const elements = Array.from(document.querySelectorAll(selectors.join(', ')));
      return elements.map(el => {
        const tag = el.tagName.toLowerCase();
        const text = getText(el);
        const classes = el.className || '';
        const id = el.id || '';
        const role = el.getAttribute('role') || '';
        const ariaLive = el.getAttribute('aria-live') || '';
        const ariaBusy = el.getAttribute('aria-busy') || '';

        let attrs = '';
        if (id) attrs += ` id="${id}"`;
        if (classes) attrs += ` class="${classes}"`;
        if (role) attrs += ` role="${role}"`;
        if (ariaLive) attrs += ` aria-live="${ariaLive}"`;
        if (ariaBusy) attrs += ` aria-busy="${ariaBusy}"`;

        return `<${tag}${attrs}>${text}</${tag}>`;
      }).join('\n');
    });
  } catch (e) {
    ctx.logger.error("Failed to capture page content", { error: e });
    return "Failed to capture page content";
  }
}

async function getRecentSteps(ctx: RunnerContext, count: number): Promise<string[]> {
  // Get recent steps from step repo if available
  try {
    if (ctx.stepRepo && typeof ctx.stepRepo.getAll === 'function') {
      const allSteps = await ctx.stepRepo.getAll();
      return allSteps
        .slice(-count)
        .map((step: any) => `${step.verb || step.type}: ${step.args?.targetDescription || step.args?.url || step.args?.condition || 'N/A'}`);
    }
  } catch (e) {
    ctx.logger.debug("Could not get recent steps", { error: e });
  }
  return [];
}

function emitWaitStatusEvent(ctx: RunnerContext, data: any): void {
  // Emit via WebSocket if available (for control client)
  if ((ctx as any).ws && typeof (ctx as any).ws.send === 'function') {
    try {
      (ctx as any).ws.send(JSON.stringify({
        event: 'ai_wait_status',
        data
      }));
    } catch (e) {
      ctx.logger.debug("Failed to emit wait status event", { error: e });
    }
  }

  // Also emit through any available event emitter
  if ((ctx as any).emit && typeof (ctx as any).emit === 'function') {
    (ctx as any).emit('ai_wait_status', data);
  }
}
