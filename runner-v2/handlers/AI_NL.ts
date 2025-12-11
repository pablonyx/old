import type { VerbHandler, CommandPayload, RunResult } from "../core/protocol.js";
import type { RunnerContext } from "../core/context.js";
import { z } from "zod";
import { createBackendClient } from "../utils/backendClient.js";

/**
 * Schema for AI_NL arguments
 */
const ArgsSchema = z.object({
  objective: z.string().describe("Natural language objective to accomplish"),
  mode: z.enum(["ai", "compiled", "dynamic", "ai_nl_execution"]).default("ai_nl_execution").describe("Execution mode"),
  timeout: z.number().int().positive().default(120000).describe("Timeout in milliseconds"),
  includeVisualContext: z.boolean().default(true).describe("Include screenshots in AI analysis"),
  successOnAllActions: z.boolean().default(false).describe("Consider test successful if all actions execute successfully"),
  verifySuccess: z.boolean().default(false).describe("Verify that the objective was actually achieved (when false, pass if execution completes)"),
  verifyOnce: z.boolean().optional().describe("Legacy: Use single-shot mode (true) or exploration-first mode (false)"),
  lockSuccessPath: z.boolean().default(false).describe("Lock successful path for future runs"),
  cachedSubsteps: z.array(z.any()).nullable().optional().describe("Cached substeps for compiled mode"),
  cacheMetadata: z.object({
    version: z.number().optional(),
    last_updated: z.string().optional(),
    llm_cost_cents: z.number().optional(),
    duration_ms: z.number().optional(),
    tokens_prompt: z.number().optional(),
    tokens_completion: z.number().optional(),
  }).optional().describe("Cache metadata"),
});

interface AISubstep {
  id: string;
  type: "thinking" | "analyzing" | "action" | "result";
  verb?: string;  // Add verb field for frontend compatibility
  content: string;
  status: "pending" | "in_progress" | "completed" | "failed";
  timestamp: number;
  metadata?: {
    action?: string;
    selector?: string;
    confidence?: number;
    cost?: number;
    error?: string;
    [key: string]: any; // Allow additional properties
  };
}

interface AIExecutionResponse {
  success: boolean;
  actions: Array<{
    verb: string;
    args: Record<string, any>;
    reasoning: string;
    confidence: number;
  }>;
  thinking_process: string[];
  substeps: AISubstep[];
  total_cost: number;
  error?: string;
}

/**
 * AI_NL handler - Executes natural language objectives using AI
 */
export class AiNlHandler implements VerbHandler {
  readonly verb = "AI_NL";

  async execute(cmd: CommandPayload, ctx: RunnerContext): Promise<RunResult> {
    try {
      // Clear substeps buffer for new execution
      this.substepsBuffer = [];

      // Parse and validate arguments
      const args = ArgsSchema.parse(cmd.args);
      const { objective, mode, includeVisualContext, successOnAllActions, verifySuccess, verifyOnce, cachedSubsteps, cacheMetadata } = args;

      // Interpolate variables in the objective
      let interpolatedObjective: string;
      try {
        interpolatedObjective = ctx.interpolateString(objective, {});
      } catch (err) {
        ctx.logger.error('Failed to interpolate objective variables', { error: err, objective });
        throw new Error(`Failed to process objective template: ${err instanceof Error ? err.message : String(err)}`);
      }
      // Use hardcoded defaults for maxAttempts and costLimit
      const maxAttempts = 10;  // Increased from 5
      const costLimit = 1.00;  // Increased from 0.10 to $1.00

      // Always use exploration mode by default
      let effectiveMode = 'ai_nl_execution';

      // Only use single-shot mode if explicitly set to 'ai' AND verifyOnce is explicitly true
      if (mode === 'ai' && verifyOnce === true) {
        effectiveMode = 'ai';
      }

      // TRACE: Step 1 - AI_NL handler receives command
      ctx.logger.info("🔍 [AI_NL_TRACE] Step 1: AI_NL handler received command", {
        commandId: cmd.id,
        objective: interpolatedObjective,
        objectiveLength: interpolatedObjective.length,
        objectivePreview: interpolatedObjective.substring(0, 50),
        fullObjective: interpolatedObjective,
        mode,
        effectiveMode,
        verifyOnce,
        containsPeriod: interpolatedObjective.includes('.'),
        containsThen: interpolatedObjective.toLowerCase().includes('then'),
        containsReload: interpolatedObjective.toLowerCase().includes('reload'),
        containsAnd: interpolatedObjective.toLowerCase().includes('and')
      });
      ctx.logger.debug("AI_NL: Initial substepsBuffer length", { bufferLength: this.substepsBuffer.length });

      // Check if we should use cached substeps
      // 'dynamic' mode is treated the same as 'ai' mode
      if (mode === "compiled" && cachedSubsteps && cachedSubsteps.length > 0) {
        ctx.logger.info("AI_NL: Using cached substeps", { count: cachedSubsteps.length });

        // Send initial substep
        await this.sendSubstep(ctx, cmd.id, {
          id: `${cmd.id}_start`,
          type: "analyzing",
          content: "Using cached execution path...",
          status: "completed",
          timestamp: Date.now(),
        });

        // Execute cached substeps
        return await this.executeCachedSubsteps(cmd, ctx, cachedSubsteps, cacheMetadata, interpolatedObjective);
      }

      // Normal AI execution
      // Send initial substep
      await this.sendSubstep(ctx, cmd.id, {
        id: `${cmd.id}_start`,
        type: "analyzing",
        content: "Analyzing page and objective...",
        status: "in_progress",
        timestamp: Date.now(),
      });

      // Prepare context for AI
      const currentUrl = ctx.page.url();
      let screenshot_base64: string | undefined;
      let page_text: string | undefined;
      let dom_snapshot: any;

      if (includeVisualContext) {
        const screenshot = await ctx.page.screenshot({
          fullPage: false,
          type: 'png'
        });
        screenshot_base64 = screenshot.toString('base64');
      }

      // Get page text
      page_text = await ctx.page.evaluate(() => {
        return document.body.innerText || "";
      });

      // Get simplified DOM
      dom_snapshot = await ctx.page.evaluate(() => {
        const getRelevantAttrs = (el: Element): Record<string, string> => {
          const attrs: Record<string, string> = {};
          const relevant = ["id", "class", "href", "src", "alt", "title", "placeholder", "value", "type", "name", "role", "aria-label"];

          for (const attr of relevant) {
            const value = el.getAttribute(attr);
            if (value) attrs[attr] = value;
          }
          return attrs;
        };

        const buildDomTree = (el: Element, depth: number = 0): any => {
          if (depth > 3) return null;

          const node: any = {
            tag: el.tagName.toLowerCase(),
            attrs: getRelevantAttrs(el),
          };

          if (el.children.length === 0) {
            const text = el.textContent?.trim();
            if (text && text.length < 100) node.text = text;
          }

          const children = [];
          for (const child of Array.from(el.children).slice(0, 10)) {
            if (child instanceof HTMLElement && child.offsetWidth > 0 && child.offsetHeight > 0) {
              const childNode = buildDomTree(child, depth + 1);
              if (childNode) children.push(childNode);
            }
          }

          if (children.length > 0) {
            node.children = children;
          }

          return node;
        };

        return buildDomTree(document.body);
      });

      // Call backend AI service
      const aiResponse = await this.callAIService(
        ctx,
        {
          objective: interpolatedObjective,
          current_url: currentUrl,
          screenshot_base64,
          dom_snapshot,
          page_text: page_text?.substring(0, 5000), // Limit text size
          max_attempts: maxAttempts,
          cost_limit: costLimit,
          include_visual_context: includeVisualContext,
          mode: effectiveMode,
          verifyOnce
        },
        cmd.id  // Pass command ID for substep association
      );

      // Log AI response details
      ctx.logger.info("AI_NL: Received AI service response", {
        success: aiResponse.success,
        actionCount: aiResponse.actions.length,
        totalCost: aiResponse.total_cost,
        hasError: !!aiResponse.error,
        error: aiResponse.error
      });

      // Log detailed action structure for debugging
      if (aiResponse.actions.length > 0) {
        ctx.logger.info("AI_NL: First action detailed structure", {
          firstAction: aiResponse.actions[0],
          verb: aiResponse.actions[0]?.verb,
          argsKeys: aiResponse.actions[0]?.args ? Object.keys(aiResponse.actions[0].args) : [],
          hasTargetDescription: aiResponse.actions[0]?.args?.['targetDescription'] !== undefined,
          targetDescription: aiResponse.actions[0]?.args?.['targetDescription']
        });
      }

      // Send thinking substeps
      for (const thought of aiResponse.thinking_process) {
        await this.sendSubstep(ctx, cmd.id, {
          id: `${cmd.id}_think_${Date.now()}`,
          type: "thinking",
          content: thought,
          status: "completed",
          timestamp: Date.now(),
        });
      }

      // Execute each action
      let allActionsSucceeded = true;
      for (let i = 0; i < aiResponse.actions.length; i++) {
        const action = aiResponse.actions[i];
        if (!action) continue;

        // Log the full action structure for debugging
        ctx.logger.info("AI_NL: Processing action", {
          index: i,
          verb: action.verb,
          hasArgs: !!action.args,
          argsKeys: action.args ? Object.keys(action.args) : [],
          fullAction: action
        });

        // Send action substep with in_progress status
        // We'll update it with the result after execution
        await this.sendSubstep(ctx, cmd.id, {
          id: `${cmd.id}_action_${i}`,
          type: "action",
          verb: action.verb,  // Add verb at top level for frontend
          content: `${action.verb}: ${action.reasoning}`,
          status: "in_progress",
          timestamp: Date.now(),
          metadata: {
            action: action.verb,
            confidence: action.confidence,
          },
        });

        try {
          // Pre-validation and fix for TYPE actions
          if (action.verb === "TYPE") {
            // Log current state of TYPE action
            ctx.logger.info("TYPE action details", {
              hasTargetDescription: !!action.args["targetDescription"],
              hasElementDescription: !!action.args["element_description"],
              hasValue: !!action.args["value"],
              hasText: !!action.args["text"],
              allArgs: action.args
            });

            // Handle missing targetDescription - check for alternative field names
            if (!action.args["targetDescription"]) {
              // Check for common alternative field names
              const alternativeFields = ["element_description", "selector", "target", "description"];
              for (const field of alternativeFields) {
                if (action.args[field]) {
                  action.args["targetDescription"] = action.args[field];
                  ctx.logger.warn(`AI_NL: Mapped ${field} to targetDescription for TYPE`, {
                    originalField: field,
                    targetDescription: action.args["targetDescription"]
                  });
                  break;
                }
              }
            }

            // Ensure we have targetDescription
            if (!action.args["targetDescription"]) {
              ctx.logger.error("AI_NL: TYPE action missing targetDescription", {
                args: action.args,
                reasoning: action.reasoning,
                availableFields: Object.keys(action.args)
              });
              throw new Error("TYPE action requires targetDescription field");
            }

            // Ensure we have text field (TYPE handler accepts both "text" and "value")
            if (!action.args["text"] && action.args["value"]) {
              action.args["text"] = action.args["value"];
              ctx.logger.info("AI_NL: Copied value to text field for TYPE", {
                value: action.args["value"]
              });
            }

            // Ensure the target description includes input-related keywords
            const description = String(action.args["targetDescription"]).toLowerCase();
            const inputKeywords = ["input", "field", "textbox", "textarea", "box"];
            const hasInputKeyword = inputKeywords.some(keyword => description.includes(keyword));

            if (!hasInputKeyword) {
              // Add input field context to the description
              action.args["targetDescription"] = `${action.args["targetDescription"]} input field`;
              ctx.logger.info("Enhanced target description for TYPE action", {
                original: action.args["targetDescription"],
                enhanced: action.args["targetDescription"]
              });
            }
          }

          // Create sub-command
          const subCommand: CommandPayload = {
            id: `${cmd.id}_action_${i}`,
            verb: action.verb,
            args: action.args,
            targetTab: cmd.targetTab
          };

          // Check if registry is available on context
          let result: RunResult;
          if ('registry' in ctx && (ctx as any).registry) {
            // Use existing registry from context
            const { dispatch } = await import('../core/dispatcher.js');
            result = await dispatch(subCommand, ctx, (ctx as any).registry);
          } else {
            // Fallback: Create a new registry instance
            const { dispatch, HandlerRegistry } = await import('../core/dispatcher.js');
            const registry = new HandlerRegistry();
            await registry.loadHandlers();
            result = await dispatch(subCommand, ctx, registry);
          }

          // Check if this is a navigation error (which is actually success for CLICK/NAVIGATE/GOTO)
          const isNavigationError = result.error &&
            result.error.toLowerCase().includes('execution context') &&
            result.error.toLowerCase().includes('destroyed');
          const isNavigationAction = ['CLICK', 'NAVIGATE', 'GOTO'].includes(action.verb);

          if (result.status === 'passed' || (isNavigationError && isNavigationAction)) {
            // Update substep to completed - only update status, not content
            await this.sendSubstep(ctx, cmd.id, {
              id: `${cmd.id}_action_${i}`,
              type: "action",
              verb: action.verb,  // Add verb at top level for frontend
              content: `${action.verb}: ${action.reasoning}`, // Keep original content
              status: "completed",
              timestamp: Date.now(),
              metadata: {
                action: action.verb,
                confidence: action.confidence,
                // Include the args for compilation
                ...action.args
              },
            });

            if (isNavigationError) {
              ctx.logger.info("AI_NL: Navigation detected after action", {
                action: action.verb,
                message: "Page navigated successfully"
              });
            }
          } else {
            allActionsSucceeded = false;
            const errorMsg = result.error || "Unknown error";
            ctx.logger.error("AI_NL: Action failed", {
              action: action.verb,
              error: errorMsg
            });

            // Update substep to failed - keep original content
            await this.sendSubstep(ctx, cmd.id, {
              id: `${cmd.id}_action_${i}`,
              type: "action",
              verb: action.verb,  // Add verb at top level for frontend
              content: `${action.verb}: ${action.reasoning}`, // Keep original content
              status: "failed",
              timestamp: Date.now(),
              metadata: {
                action: action.verb,
                confidence: action.confidence,
                error: errorMsg, // Include error in metadata instead
                // Include the args for compilation even on failure
                ...action.args
              },
            });

            // Stop on high-confidence failures
            if (action.confidence > 0.8) {
              ctx.logger.warn("High-confidence action failed, stopping execution");
              break;
            }
          }

          // Wait between actions - navigation handlers already call waitForDomSettle
          if (action.verb === "NAVIGATE" || action.verb === "GOTO") {
            // Navigation handlers already wait for DOM to settle, but add a small buffer
            ctx.logger.info("AI_NL: Post-navigation buffer wait");
            await ctx.page.waitForTimeout(300);
          } else {
            // Standard wait between other actions
            await ctx.page.waitForTimeout(500);
          }

        } catch (error) {
          allActionsSucceeded = false;
          ctx.logger.error("AI_NL: Action execution error", {
            action: action.verb,
            error
          });
          break;
        }
      }

      // Log final state for debugging
      ctx.logger.info("AI_NL: Final execution state", {
        allActionsSucceeded,
        aiResponseSuccess: aiResponse.success,
        aiResponseError: aiResponse.error,
        actionCount: aiResponse.actions.length
      });

      // Send final result substep with detailed failure information
      // Default behavior: Pass if execution completes (unless verifySuccess is true)
      let finalStatus: "completed" | "failed";

      if (!verifySuccess) {
        // Default mode: Always pass if execution completes, regardless of action results or AI verdict
        finalStatus = "completed";
      } else {
        // Verify mode: Check actual success based on successOnAllActions setting
        if (successOnAllActions) {
          // When successOnAllActions is true, pass if all actions succeeded
          finalStatus = allActionsSucceeded ? "completed" : "failed";
        } else {
          // Original behavior: require both AI success and all actions to pass
          finalStatus = (aiResponse.success && allActionsSucceeded) ? "completed" : "failed";
        }
      }

      // Determine the specific failure/completion reason for the message
      let resultContent = "";
      let errorMessage = "";

      if (!verifySuccess && !allActionsSucceeded) {
        // Execution completed with some failed actions (but we're still passing)
        resultContent = `Objective execution completed with ${aiResponse.actions.length} actions (some failed). Cost: $${aiResponse.total_cost.toFixed(4)}`;
      } else if (!verifySuccess) {
        // Normal completion in non-verify mode
        resultContent = `Objective execution completed successfully. Cost: $${aiResponse.total_cost.toFixed(4)}`;
      } else if (!allActionsSucceeded && !aiResponse.success) {
        resultContent = `Objective failed: Some actions failed to execute AND objective was not achieved. ${aiResponse.error || ""}`;
        errorMessage = resultContent;
      } else if (!allActionsSucceeded) {
        resultContent = `Objective failed: Some actions failed to execute properly.`;
        errorMessage = "Some actions failed to execute properly";
      } else if (!aiResponse.success && allActionsSucceeded && successOnAllActions) {
        // All actions succeeded but AI determined objective wasn't met - however successOnAllActions is true
        resultContent = `Objective completed successfully (all actions passed). AI verdict: ${aiResponse.error || "objective not met"} - overridden by successOnAllActions setting.`;
      } else if (!aiResponse.success) {
        // All actions succeeded but AI determined objective wasn't met
        resultContent = `Objective not achieved: All ${aiResponse.actions.length} actions completed successfully, but the AI determined the objective was not met. ${aiResponse.error || "The final state does not match the expected outcome."}`;
        errorMessage = `All actions succeeded but objective not achieved: ${aiResponse.error || "The final state does not match the expected outcome"}`;
      } else {
        // Success case
        resultContent = `Objective completed successfully. Cost: $${aiResponse.total_cost.toFixed(4)}`;
      }

      ctx.logger.info("AI_NL: Sending final result substep", {
        commandId: cmd.id,
        substepId: `${cmd.id}_result`,
        type: "result",
        status: finalStatus,
        resultContent: resultContent,
        totalCost: aiResponse.total_cost
      });

      await this.sendSubstep(ctx, cmd.id, {
        id: `${cmd.id}_result`,
        type: "result",
        content: resultContent,
        status: finalStatus,
        timestamp: Date.now(),
        metadata: {
          cost: aiResponse.total_cost,
        },
      });

      ctx.logger.info("AI_NL: Final substepsBuffer state", {
        bufferLength: this.substepsBuffer.length,
        substeps: this.substepsBuffer.map(s => ({
          id: s.id,
          type: s.type,
          content: s.content.substring(0, 50) + '...',
          status: s.status
        }))
      });

      if (finalStatus === "completed") {
        return {
          id: cmd.id,
          verb: this.verb,
          status: "passed",
          store: {
            objective: interpolatedObjective,
            actions_taken: aiResponse.actions.length,
            total_cost: aiResponse.total_cost,
            substeps: this.substepsBuffer.map(s => ({
              ...s,
              verb: s.metadata?.action || 'UNKNOWN',  // Ensure verb is included
              args: (() => {
                // Extract args from metadata, excluding the action field
                const { action, confidence, ...args } = s.metadata || {};
                return args;
              })()
            })), // Include substeps with proper verb field
          },
        };
      } else {
        return {
          id: cmd.id,
          verb: this.verb,
          status: "error",
          error: errorMessage || aiResponse.error || "Failed to complete objective",
          store: {
            substeps: this.substepsBuffer.map(s => ({
              ...s,
              verb: s.metadata?.action || 'UNKNOWN',  // Ensure verb is included
              args: (() => {
                // Extract args from metadata, excluding the action field
                const { action, confidence, ...args } = s.metadata || {};
                return args;
              })()
            })), // Include substeps with proper verb field even on error
            objective: interpolatedObjective,
            actions_taken: aiResponse.actions.length,
            total_cost: aiResponse.total_cost,
            allActionsSucceeded,
            aiSuccess: aiResponse.success,
          },
        };
      }

    } catch (error) {
      ctx.logger.error("AI_NL: Handler error", { error });

      // Send error result substep so frontend knows execution is complete
      await this.sendSubstep(ctx, cmd.id, {
        id: `${cmd.id}_error`,
        type: "result",
        content: `Execution failed: ${error instanceof Error ? error.message : String(error)}`,
        status: "failed",
        timestamp: Date.now(),
        metadata: {
          error: error instanceof Error ? error.message : String(error)
        },
      });

      return {
        id: cmd.id,
        verb: this.verb,
        status: "error",
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  private async callAIService(
    ctx: RunnerContext,
    request: any,
    commandId: string
  ): Promise<AIExecutionResponse> {
    const backendClient = createBackendClient(ctx.logger);

    try {
      const response = await backendClient.executeObjective({
        // TRACE: Step 2 - Sending objective to backend
        objective: (() => {
          ctx.logger.info("🔍 [AI_NL_TRACE] Step 2: Sending to backend AI service", {
            commandId,
            objective: request.objective,
            objectiveLength: request.objective.length,
            fullObjective: request.objective,
            mode: request.mode || 'ai',
            sessionId: ctx.runId
          });
          return request.objective;
        })(),
        session_id: ctx.runId, // Use the actual studio session ID from context
        current_url: request.current_url,
        dom_snapshot: request.dom_snapshot || {},
        screenshot_base64: request.screenshot_base64,
        page_text: request.page_text || '',
        include_visual_context: request.include_visual_context,
        max_attempts: request.max_attempts,
        timeout: request.timeout || 120000, // Use provided timeout or default to 2 minutes
        cost_limit: request.cost_limit,
        lock_success_path: false, // Default value
        mode: request.mode || 'ai', // Pass mode from request
        verifyOnce: request.verifyOnce !== undefined ? request.verifyOnce : true, // Pass verifyOnce if provided
        step_id: commandId  // Pass the command ID for substep association
      });

      return response;
    } catch (error) {
      ctx.logger.error("AI service call failed", {
        error: error instanceof Error ? error.message : String(error)
      });
      throw error;
    }
  }

  private substepsBuffer: AISubstep[] = [];

  private async sendSubstep(ctx: RunnerContext, stepId: string, substep: AISubstep) {
    // Only store completed action substeps in the buffer to avoid duplicates
    // We send in-progress updates for UI feedback but don't save them
    if (substep.type === 'action' && substep.status === 'completed') {
      this.substepsBuffer.push(substep);

      ctx.logger.debug("AI_NL: Added completed action substep to buffer", {
        substep: substep.content,
        bufferSize: this.substepsBuffer.length,
        hasMetadata: !!substep.metadata,
        metadata: substep.metadata
      });
    } else {
      ctx.logger.debug("AI_NL: Sending substep for UI only (not buffering)", {
        type: substep.type,
        status: substep.status,
        content: substep.content
      });
    }

    // Try to send via WebSocket if available (for backwards compatibility)
    const hasWebSocket = !!(ctx as any).ws;
    const wsReadyState = hasWebSocket ? (ctx as any).ws.readyState : null;

    ctx.logger.info("AI_NL: WebSocket availability check", {
      hasWebSocket,
      wsReadyState,
      wsReadyStateDesc: wsReadyState === 0 ? 'CONNECTING' :
                       wsReadyState === 1 ? 'OPEN' :
                       wsReadyState === 2 ? 'CLOSING' :
                       wsReadyState === 3 ? 'CLOSED' : 'UNKNOWN',
      stepId,
      substepType: substep.type,
      substepStatus: substep.status
    });

    if ((ctx as any).ws && wsReadyState === 1) {
      const event = {
        event: "ai_substep",  // Changed from 'type' to 'event' to match frontend expectations
        stepId,
        substep,
      };
      ctx.logger.info("AI_NL: Sending substep via WebSocket", {
        stepId,
        substepId: substep.id,
        type: substep.type,
        status: substep.status,
        hasMetadata: !!substep.metadata,
        metadataKeys: substep.metadata ? Object.keys(substep.metadata) : []
      });

      try {
        (ctx as any).ws.send(JSON.stringify(event));
        ctx.logger.debug("AI_NL: Successfully sent substep via WebSocket");
      } catch (error) {
        ctx.logger.error("AI_NL: Failed to send substep via WebSocket", {
          error: error instanceof Error ? error.message : String(error),
          wsReadyState
        });
      }
    } else {
      ctx.logger.warn("AI_NL: Cannot send substep - WebSocket not available or not open", {
        hasWebSocket,
        wsReadyState,
        stepId,
        substepType: substep.type,
        isResultSubstep: substep.type === 'result'
      });

      // If this is a result substep and we can't send it via WebSocket,
      // we have a problem because the frontend won't know the step is complete
      if (substep.type === 'result') {
        ctx.logger.error("AI_NL: CRITICAL - Cannot send result substep, frontend will not update status!", {
          stepId,
          substepStatus: substep.status,
          wsState: wsReadyState
        });
      }
    }
  }

  // Removed unused wait method

  private async executeCachedSubsteps(
    cmd: CommandPayload,
    ctx: RunnerContext,
    cachedSubsteps: any[],
    cacheMetadata?: any,
    interpolatedObjective?: string
  ): Promise<RunResult> {
    ctx.logger.info("[AI_NL_CACHED] Executing cached substeps", {
      stepId: cmd.id,
      substepCount: cachedSubsteps.length,
      substeps: cachedSubsteps.map((s, i) => ({
        index: i,
        verb: s.verb || 'MISSING',
        hasArgs: !!s.args,
        reasoning: s.reasoning?.substring(0, 50) || 'none'
      }))
    });

    let allActionsSucceeded = true;
    const startTime = Date.now();

    // Execute each cached substep
    for (let i = 0; i < cachedSubsteps.length; i++) {
      const substep = cachedSubsteps[i];
      if (!substep) continue;

      // Skip substeps without a verb
      if (!substep.verb) {
        ctx.logger.warn(`[AI_NL_CACHED] Skipping cached substep ${i} without verb`);
        continue;
      }

      ctx.logger.info(`[AI_NL_CACHED] Executing substep ${i}/${cachedSubsteps.length}`, {
        verb: substep.verb,
        args: substep.args,
        reasoning: substep.reasoning,
        substepId: `${cmd.id}_cached_${i}`
      });

      // Send action substep
      // Check if reasoning already includes the verb prefix to avoid duplication
      let content = substep.reasoning || "Cached action";
      if (!content.startsWith(`${substep.verb}:`)) {
        content = `${substep.verb || 'Unknown'}: ${content}`;
      }

      await this.sendSubstep(ctx, cmd.id, {
        id: `${cmd.id}_cached_${i}`,
        type: "action",
        verb: substep.verb || 'UNKNOWN',  // Add verb at top level for frontend
        content: content,
        status: "in_progress",
        timestamp: Date.now(),
        metadata: {
          action: substep.verb || 'UNKNOWN',
          confidence: substep.confidence || 1.0,
        },
      });

      try {
        // Create sub-command
        const subCommand: CommandPayload = {
          id: `${cmd.id}_cached_${i}`,
          verb: substep.verb,
          args: substep.args || {},
          targetTab: cmd.targetTab
        };

        // Execute the action
        let result: RunResult;
        if ('registry' in ctx && (ctx as any).registry) {
          const { dispatch } = await import('../core/dispatcher.js');
          result = await dispatch(subCommand, ctx, (ctx as any).registry);
        } else {
          const { dispatch, HandlerRegistry } = await import('../core/dispatcher.js');
          const registry = new HandlerRegistry();
          await registry.loadHandlers();
          result = await dispatch(subCommand, ctx, registry);
        }

        if (result.status === 'passed') {
          // Update substep to completed
          // Don't append SUCCESS if it's already in the content
          let completedContent = content;
          if (!content.includes(" - SUCCESS")) {
            completedContent = `${content} - SUCCESS`;
          }

          await this.sendSubstep(ctx, cmd.id, {
            id: `${cmd.id}_cached_${i}`,
            type: "action",
            verb: substep.verb || 'UNKNOWN',  // Add verb at top level for frontend
            content: completedContent,
            status: "completed",
            timestamp: Date.now(),
            metadata: {
              action: substep.verb || 'UNKNOWN',
              confidence: substep.confidence || 1.0,
            },
          });
        } else {
          allActionsSucceeded = false;
          const errorMsg = result.error || "Unknown error";
          ctx.logger.error("AI_NL: Cached action failed", {
            action: substep.verb || 'UNKNOWN',
            error: errorMsg
          });

          // Update substep to failed
          let failedContent = content;
          if (!content.includes(" - FAILED")) {
            failedContent = `${content} - FAILED: ${errorMsg}`;
          }

          await this.sendSubstep(ctx, cmd.id, {
            id: `${cmd.id}_cached_${i}`,
            type: "action",
            verb: substep.verb || 'UNKNOWN',  // Add verb at top level for frontend
            content: failedContent,
            status: "failed",
            timestamp: Date.now(),
            metadata: {
              action: substep.verb || 'UNKNOWN',
              confidence: substep.confidence || 1.0,
            },
          });

          // Stop on failure
          break;
        }

        // Wait between actions - navigation handlers already call waitForDomSettle
        if (substep.verb === "NAVIGATE" || substep.verb === "GOTO") {
          // Navigation handlers already wait for DOM to settle, but add a small buffer
          ctx.logger.info("AI_NL: Post-navigation buffer wait (cached)");
          await ctx.page.waitForTimeout(300);
        } else {
          // Standard wait between other actions
          await ctx.page.waitForTimeout(300);
        }

      } catch (error) {
        allActionsSucceeded = false;
        ctx.logger.error("AI_NL: Cached action execution error", {
          action: substep.verb || 'UNKNOWN',
          error
        });
        break;
      }
    }

    // Calculate duration
    const duration_ms = Date.now() - startTime;

    // Send final result substep
    const finalStatus = allActionsSucceeded ? "completed" : "failed";
    await this.sendSubstep(ctx, cmd.id, {
      id: `${cmd.id}_result`,
      type: "result",
      content: finalStatus === "completed"
        ? `Cached execution completed successfully in ${duration_ms}ms`
        : `Cached execution failed`,
      status: finalStatus,
      timestamp: Date.now(),
      metadata: {
        // Duration and cache info are in the content message
      },
    });

    if (finalStatus === "completed") {
      return {
        id: cmd.id,
        verb: this.verb,
        status: "passed",
        store: {
          objective: interpolatedObjective,
          actions_taken: cachedSubsteps.length,
          duration_ms,
          from_cache: true,
          cache_metadata: cacheMetadata,
          substeps: this.substepsBuffer.map(s => ({
            ...s,
            verb: s.metadata?.action || 'UNKNOWN',  // Ensure verb is included
            args: (() => {
              // Extract args from metadata, excluding the action field
              const { action, confidence, ...args } = s.metadata || {};
              return args;
            })()
          })), // Include substeps with proper verb field
        },
      };
    } else {
      return {
        id: cmd.id,
        verb: this.verb,
        status: "error",
        error: "Failed to execute cached substeps",
        store: {
          substeps: this.substepsBuffer.map(s => ({
            ...s,
            verb: s.metadata?.action || 'UNKNOWN',  // Ensure verb is included
            args: (() => {
              // Extract args from metadata, excluding the action field
              const { action, confidence, ...args } = s.metadata || {};
              return args;
            })()
          })), // Include substeps with proper verb field even on error
        },
      };
    }
  }
}

const handler = new AiNlHandler();
export const verb = handler.verb;
export const execute = handler.execute.bind(handler);
