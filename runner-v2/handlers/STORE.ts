import type { CommandPayload, RunResult } from "../core/protocol.js";
import type { RunnerContext } from "../core/context.js";

export const verb = "STORE";

interface StoreArgs {
  variableName: string;
  extractionMethod: "javascript" | "ai" | "selector" | "url" | "title";
  javascriptCode?: string;
  aiPrompt?: string;
  selector?: string;
  attribute?: string;
  transformation?: "uppercase" | "lowercase" | "trim" | "number" | "boolean" | "json" | "none";
  fallbackValue?: string;
  timeout?: number;
}

export async function execute(cmd: CommandPayload, ctx: RunnerContext): Promise<RunResult> {
  const args = cmd.args as unknown as StoreArgs;

  try {
    // Validate variable name
    if (!args.variableName || !/^[A-Z][A-Z0-9_]*$/.test(args.variableName)) {
      throw new Error("variableName must be uppercase with underscores (e.g., MY_VARIABLE)");
    }

    let value: unknown;
    const timeout = args.timeout || 5000;

    // Extract value based on method
    switch (args.extractionMethod) {
      case "javascript": {
        if (!args.javascriptCode) {
          throw new Error("javascriptCode is required for javascript extraction method");
        }

        try {
          value = await ctx.page.evaluate((code) => {
            try {
              const func = new Function(
                'document', 'window', 'location', 'navigator',
                `"use strict"; return (${code});`
              );
              return func(document, window, location, navigator);
            } catch (error) {
              throw new Error(`JavaScript evaluation error: ${error}`);
            }
          }, args.javascriptCode);
        } catch (error) {
          const errorMsg = error instanceof Error ? error.message : String(error);
          ctx.logger.warn(`JavaScript extraction failed: ${errorMsg}`);
          value = args.fallbackValue;
        }
        break;
      }

      case "ai": {
        if (!args.aiPrompt) {
          throw new Error("aiPrompt is required for ai extraction method");
        }

        // Get page context for AI
        const screenshot = await ctx.page.screenshot();
        const screenshotBase64 = screenshot.toString('base64');
        const url = ctx.page.url();
        const title = await ctx.page.title();

        // Call LLM to extract value
        // TODO: Implement LLM client in context
        const result = await (ctx as any).llmClient?.extractValue({
          prompt: args.aiPrompt,
          screenshot: screenshotBase64,
          url,
          title,
          timeout,
        }) || { value: args.fallbackValue };

        value = result.value || args.fallbackValue;
        break;
      }

      case "selector": {
        if (!args.selector) {
          throw new Error("selector is required for selector extraction method");
        }

        const selector = ctx.interpolateString(args.selector, {});
        const element = await ctx.page.$(selector);

        if (!element) {
          ctx.logger.warn(`Element not found: ${selector}`);
          value = args.fallbackValue;
        } else {
          if (args.attribute) {
            value = await element.getAttribute(args.attribute);
          } else {
            value = await element.textContent();
          }
        }
        break;
      }

      case "url": {
        value = ctx.page.url();
        break;
      }

      case "title": {
        value = await ctx.page.title();
        break;
      }

      default:
        throw new Error(`Invalid extraction method: ${args.extractionMethod}`);
    }

    // Apply transformation
    if (value !== null && value !== undefined && args.transformation && args.transformation !== "none") {
      const stringValue = String(value);

      switch (args.transformation) {
        case "uppercase":
          value = stringValue.toUpperCase();
          break;
        case "lowercase":
          value = stringValue.toLowerCase();
          break;
        case "trim":
          value = stringValue.trim();
          break;
        case "number":
          value = parseFloat(stringValue);
          if (isNaN(value as number)) {
            throw new Error(`Cannot convert "${stringValue}" to number`);
          }
          break;
        case "boolean":
          value = stringValue.toLowerCase() === "true" || stringValue === "1";
          break;
        case "json":
          try {
            value = JSON.parse(stringValue);
          } catch {
            throw new Error(`Cannot parse "${stringValue}" as JSON`);
          }
          break;
      }
    }

    // Use fallback if value is null/undefined
    if (value === null || value === undefined) {
      value = args.fallbackValue || "";
    }

    // Store the variable in the context store
    ctx.store.set(args.variableName, String(value));

    // Send variable update event to frontend
    if ((ctx as any).ws && (ctx as any).ws.readyState === 1) { // WebSocket.OPEN
      const variableUpdate = {
        event: 'variable_update',
        data: {
          name: args.variableName,
          value: String(value),
          type: typeof value,
          source: args.extractionMethod === 'ai' ? 'ai' : 'javascript',
          timestamp: Date.now(),
          reserved: false
        }
      };
      (ctx as any).ws.send(JSON.stringify(variableUpdate));
      ctx.logger.debug("Sent variable update to frontend", { variable: args.variableName });
    }

    // Also trigger generic notification (for backwards compatibility)
    if ((ctx as any).notifyVariablesChanged) {
      (ctx as any).notifyVariablesChanged();
    }

    // Also return it in the store field for the dispatcher (backwards compatibility)
    const variables: Record<string, unknown> = {};
    variables[args.variableName] = value;

    // ctx.logger.info("Stored variable", {
    //   name: args.variableName,
    //   value,
    //   method: args.extractionMethod,
    //   transformation: args.transformation,
    // });

    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "passed",
      store: {
        variables,
        extractedValue: value,
        variableType: typeof value,
      },
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    ctx.logger.error("STORE failed", { error: errorMessage, args });

    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "error",
      error: errorMessage,
    };
  }
}
