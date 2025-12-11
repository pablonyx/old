import { readdirSync } from "fs";
import { join } from "path";
import { fileURLToPath } from "url";
import type { CommandPayload, RunResult, VerbHandler } from "./protocol.js";
import type { RunnerContext } from "./context.js";
import { metrics } from "./metrics.js";
import { mapErrorToRunnerError } from "./errorMapper.js";
import { getArtifactCollector } from "./artifactCollector.js";
import { readFileSync } from "fs";

const __dirname = fileURLToPath(new URL(".", import.meta.url));

// Load verb aliases
let verbAliases: Record<string, string> = {};
try {
  // Try to load from runner/shared/verbAlias.json
  const aliasPath = join(__dirname, "../../runner/shared/verbAlias.json");
  const aliasData = readFileSync(aliasPath, 'utf-8');
  verbAliases = JSON.parse(aliasData);
  // Loaded verb aliases
} catch (error) {
  // Fallback to minimal aliases if file not found
  verbAliases = {
    "AI_ASSERT": "AI_ASSERTION",
    "GOTO": "NAVIGATE"
  };
  console.warn("[Dispatcher] Could not load verbAlias.json, using fallback aliases");
}

interface HandlerModule {
  verb?: string;
  execute?: (cmd: CommandPayload, ctx: RunnerContext) => Promise<RunResult>;
}

export class HandlerRegistry {
  private handlers = new Map<string, VerbHandler>();

  /**
   * Load all handlers from the handlers directory
   */
  async loadHandlers(): Promise<void> {
    const handlersDir = join(__dirname, "../handlers");

    try {
      const files = readdirSync(handlersDir).filter(
        (file) => file.endsWith(".js") && !file.endsWith(".d.ts"),
      );

      for (const file of files) {
        try {
          const modulePath = join(handlersDir, file);
          const module = (await import(modulePath)) as HandlerModule;

          if (module.verb && typeof module.execute === "function") {
            this.handlers.set(module.verb, {
              verb: module.verb,
              execute: module.execute,
            });
            // Loaded handler

            // Also register aliases that point to this verb
            for (const [alias, target] of Object.entries(verbAliases)) {
              if (target === module.verb && alias !== module.verb) {
                // Registering alias
                // Note: We don't duplicate the handler, the dispatch function handles aliasing
              }
            }
          }
        } catch (error) {
          console.error(`[Dispatcher] Failed to load handler ${file}:`, error);
        }
      }
    } catch (error) {
      console.error("[Dispatcher] Failed to read handlers directory:", error);
    }
  }

  /**
   * Register a handler manually
   */
  register(handler: VerbHandler): void {
    this.handlers.set(handler.verb, handler);
  }

  /**
   * Get a handler by verb
   */
  getHandler(verb: string): VerbHandler | undefined {
    return this.handlers.get(verb);
  }

  /**
   * Get all registered verbs
   */
  getVerbs(): string[] {
    return Array.from(this.handlers.keys());
  }
}

/**
 * Recursively substitute variables in command arguments
 */
function substituteVariables(obj: any, ctx: RunnerContext): any {
  if (typeof obj === 'string') {
    return ctx.interpolateString(obj, {});
  }

  if (Array.isArray(obj)) {
    return obj.map(item => substituteVariables(item, ctx));
  }

  if (obj && typeof obj === 'object') {
    const result: any = {};
    for (const [key, value] of Object.entries(obj)) {
      result[key] = substituteVariables(value, ctx);
    }
    return result;
  }

  return obj;
}

// Track if this is the first command (for rrweb recording)
let isFirstCommand = true;

/**
 * Dispatch a command to the appropriate handler
 */
export async function dispatch(
  cmd: CommandPayload,
  ctx: RunnerContext,
  registry: HandlerRegistry,
): Promise<RunResult> {
  // Check execution context for step delays
  if (process.env['EXECUTION_CONTEXT'] && cmd.verb !== 'SESSION_END') {
    try {
      const executionContext = JSON.parse(process.env['EXECUTION_CONTEXT']);
      if (executionContext.mode === 'demo' && executionContext.step_delay_ms) {
        const delayMs = parseInt(executionContext.step_delay_ms, 10);
        if (delayMs > 0) {
          ctx.logger.info(`[Dispatcher] Demo mode: adding ${delayMs}ms delay before step`);
          await new Promise(resolve => setTimeout(resolve, delayMs));
        }
      }
    } catch (e) {
      // Ignore parsing errors
    }
  }

  // Apply verb aliasing
  const originalVerb = cmd.verb;
  const canonicalVerb = verbAliases[cmd.verb] || cmd.verb;

  if (canonicalVerb !== originalVerb) {
    ctx.logger.debug(`[Dispatcher] Applying verb alias: ${originalVerb} -> ${canonicalVerb}`);
  }

  const handler = registry.getHandler(canonicalVerb);

  if (!handler) {
    // Try original verb as fallback
    const fallbackHandler = registry.getHandler(originalVerb);
    if (fallbackHandler) {
      ctx.logger.debug(`[Dispatcher] Using original verb ${originalVerb} as fallback`);
      return await dispatch({ ...cmd, verb: originalVerb }, ctx, registry);
    }

    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "error",
      error: `Unknown verb: ${cmd.verb} (tried alias: ${canonicalVerb}). Available verbs: ${registry.getVerbs().join(", ")}`,
    };
  }

  // Start rrweb recording on first command (excluding SESSION_END)
  if (isFirstCommand && ctx.rrwebRecorder && cmd.verb !== 'SESSION_END') {
    isFirstCommand = false;
    if (!ctx.rrwebRecorder.isActive()) {
      try {
        ctx.logger.info('[Dispatcher] Starting rrweb recording on first command');
        await ctx.rrwebRecorder.startRecording();

        // Update context's recording start time to match rrweb's actual start time
        ctx.recordingStartTime = ctx.rrwebRecorder.getRecordingStartTime();
        ctx.logger.info('[Dispatcher] Updated context recording start time', {
          recordingStartTime: ctx.recordingStartTime,
          recordingStartTimeISO: new Date(ctx.recordingStartTime).toISOString()
        });

        // Also update artifact collector's recording start time
        const artifactCollector = getArtifactCollector();
        if (artifactCollector) {
          artifactCollector.setRecordingStartTime(ctx.recordingStartTime);
          ctx.logger.info('[Dispatcher] Updated artifact collector recording start time');
        }
      } catch (error) {
        ctx.logger.warn('[Dispatcher] Failed to start rrweb recording', { error });
      }
    }
  }

  const startTime = Date.now();

  // Track step timing
  ctx.stepTimings.set(cmd.id, {
    start: startTime,
    rrTime: ctx.recordingStartTime > 0 ? startTime - ctx.recordingStartTime : 0
  });

  // DEBUG: Log step timing start
  ctx.logger.info(`[STEP TIMING] Starting step ${cmd.id}:`, {
    verb: cmd.verb,
    startTime,
    startTimeISO: new Date(startTime).toISOString(),
    rrTime: ctx.recordingStartTime > 0 ? startTime - ctx.recordingStartTime : 0,
    recordingStartTime: ctx.recordingStartTime
  });

  // Add rrweb step marker for start
  if (ctx.rrwebRecorder && ctx.rrwebRecorder.isActive()) {
    await ctx.rrwebRecorder.addStepMarker(cmd.id, 'start');
  }

  try {
    // Pre-process command args to substitute variables
    ctx.logger.debug("=== VARIABLE SUBSTITUTION ===");
    ctx.logger.debug(`Original args: ${JSON.stringify(cmd.args, null, 2)}`);

    const processedArgs = substituteVariables(cmd.args, ctx);
    const processedCmd = { ...cmd, args: processedArgs };

    // Log if any variables were substituted
    if (JSON.stringify(cmd.args) !== JSON.stringify(processedArgs)) {
      ctx.logger.info("Variables were substituted in command args");
      ctx.logger.debug(`Processed args: ${JSON.stringify(processedArgs, null, 2)}`);
    } else {
      ctx.logger.debug("No variable substitution needed");
    }

    ctx.logger.info(`Executing ${cmd.verb}`, {
      id: cmd.id,
      args: processedCmd.args,
      meta: cmd.meta,
    });

    // Get artifact collector for screenshots
    const artifactCollector = getArtifactCollector();

    // Capture screenshot before step execution (skip for certain verbs)
    const skipScreenshotVerbs = [
      // Session/timing/storage
      'SESSION_END', 'WAIT', 'STORE',

      // Keyboard events
      'KEYDOWN', 'KEYUP',

      // Data extraction (no visual change)
      'GET_PAGE_INFO', 'FIND_ELEMENTS', 'GET_CLICKABLE_ELEMENTS', 'GET_PAGE_TEXT',

      // Variable/clipboard operations
      'COPY_TO_CLIPBOARD', 'COPY', 'LOAD_VARIABLES',

      // Authentication/session management
      'AUTH_SAVE_CONTEXT', 'AUTH_VALIDATE',

      // Email operations (backend only)
      'EMAIL_CREATE_INBOX', 'EMAIL_EXTRACT', 'WAIT_FOR_EMAIL',

      // Internal/utility
      'NL_AGENT_VERDICT', 'RETRY_STEP', 'OPEN_TAB'
    ];
    if (artifactCollector && !skipScreenshotVerbs.includes(cmd.verb)) {
      try {
        const beforeScreenshotBuffer = await ctx.page.screenshot({
          fullPage: false
        });
        const beforeScreenshot = beforeScreenshotBuffer.toString('base64');
        artifactCollector.addScreenshot(cmd.id, 'before', beforeScreenshot);
      } catch (error) {
        ctx.logger.debug(`Failed to capture before screenshot: ${error}`);
      }
    }

    ctx.logger.info("before the execute")
    const result = await handler.execute(processedCmd, ctx);
    ctx.logger.info("after the execute")

    // Update step timing after execution
    const endTime = Date.now();
    const timing = ctx.stepTimings.get(cmd.id);
    if (timing) {
      timing.end = endTime;
      timing.duration = endTime - timing.start;

      // DEBUG: Log step timing completion
      ctx.logger.info(`[STEP TIMING] Completed step ${cmd.id}:`, {
        verb: cmd.verb,
        startTime: timing.start,
        endTime: timing.end,
        duration: timing.duration,
        rrTime: timing.rrTime
      });

      // Add timing info to result store
      if (!result.store) {
        result.store = {};
      }
      result.store['__timing'] = {
        start: timing.start,
        end: timing.end,
        duration: timing.duration,
        rrTime: timing.rrTime
      };
      ctx.logger.info(`[STEP TIMING] Added timing to result.store.__timing for step ${cmd.id}`);
    }

    // Add rrweb step marker for end
    if (ctx.rrwebRecorder && ctx.rrwebRecorder.isActive()) {
      await ctx.rrwebRecorder.addStepMarker(cmd.id, 'end', result.status);
    }

    // Capture screenshot after step execution
    if (artifactCollector && !skipScreenshotVerbs.includes(cmd.verb)) {
      try {
        const afterScreenshotBuffer = await ctx.page.screenshot({
          fullPage: false
        });
        const afterScreenshot = afterScreenshotBuffer.toString('base64');
        artifactCollector.addScreenshot(cmd.id, 'after', afterScreenshot);
      } catch (error) {
        ctx.logger.debug(`Failed to capture after screenshot: ${error}`);
      }
    }

    // Store any variables from the result
    if (result.store) {
      for (const [key, value] of Object.entries(result.store)) {
        ctx.store.set(key, String(value));
        // ctx.logger.debug(`Stored variable: ${key} = ${value}`);
      }
      metrics.recordVariableStoreSize(ctx.store.size);
    }

    // Store the step in the repository
    ctx.stepRepo.append(cmd, result, startTime);

    const duration = Date.now() - startTime;
    ctx.logger.info(`Completed ${cmd.verb}`, {
      id: cmd.id,
      status: result.status,
      duration,
      actualStartTime: startTime,
      actualEndTime: Date.now()
    });

    // Record metrics
    metrics.recordFromResult(cmd.verb, result, duration);

    // Track in artifact collector
    if (artifactCollector && cmd.verb !== "SESSION_END") {
      const timing = ctx.stepTimings.get(cmd.id);
      artifactCollector.addEvent({
        stepId: cmd.id,
        type: cmd.verb,
        status: result.status === "passed" ? "passed" : "failed",
        startTime: new Date(startTime).toISOString(),
        endTime: new Date().toISOString(),
        duration,
        description: cmd.meta?.userVisibleTitle || (cmd.args && 'description' in cmd.args ? String(cmd.args['description']) : cmd.verb),
        ...(timing?.rrTime !== undefined && { rrTime: timing.rrTime })
      });
      artifactCollector.endStep(cmd.id);
    }

    return result;
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);

    // Map error to structured format
    const runnerError = mapErrorToRunnerError(error, {
      verb: cmd.verb,
      ...cmd.args,
    });

    const result: RunResult = {
      id: cmd.id,
      verb: cmd.verb,
      status: "error",
      error: errorMessage,
      errorDetails: runnerError,
    };

    // Store failed step too
    ctx.stepRepo.append(cmd, result, startTime);

    // Update step timing on error
    const errorEndTime = Date.now();
    const errorTiming = ctx.stepTimings.get(cmd.id);
    if (errorTiming) {
      errorTiming.end = errorEndTime;
      errorTiming.duration = errorEndTime - errorTiming.start;

      // Add timing info to error result
      if (!result.store) {
        result.store = {};
      }
      result.store['__timing'] = {
        start: errorTiming.start,
        end: errorTiming.end,
        duration: errorTiming.duration,
        rrTime: errorTiming.rrTime
      };
      ctx.logger.info(`[STEP TIMING] Added timing to error result for step ${cmd.id}`);
    }

    // Add rrweb step marker for error end
    if (ctx.rrwebRecorder && ctx.rrwebRecorder.isActive()) {
      await ctx.rrwebRecorder.addStepMarker(cmd.id, 'end', 'error');
    }

    const duration = errorEndTime - startTime;
    ctx.logger.error(`Failed ${cmd.verb}`, {
      id: cmd.id,
      error: errorMessage,
      errorCode: runnerError.code,
      duration,
      actualStartTime: startTime,
      actualEndTime: errorEndTime
    });

    // Record metrics for failed execution
    metrics.recordFromResult(cmd.verb, result, duration);

    // Track error in artifact collector
    const artifactCollector = getArtifactCollector();
    if (artifactCollector && cmd.verb !== "SESSION_END") {
      const timing = ctx.stepTimings.get(cmd.id);
      artifactCollector.addEvent({
        stepId: cmd.id,
        type: cmd.verb,
        status: "error",
        startTime: new Date(startTime).toISOString(),
        endTime: new Date().toISOString(),
        duration,
        description: cmd.meta?.userVisibleTitle || (cmd.args && 'description' in cmd.args ? String(cmd.args['description']) : cmd.verb),
        error: errorMessage,
        ...(timing?.rrTime !== undefined && { rrTime: timing.rrTime })
      });
      artifactCollector.endStep(cmd.id);
    }

    return result;
  }
}
