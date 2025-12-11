import type { CommandPayload, RunResult } from "../core/protocol.js";
import type { RunnerContext } from "../core/context.js";
import { createBackendClient } from "../utils/backendClient.js";

export const verb = "AI_ASSERTION";

interface AIAssertionArgs {
  assertion: string;
  context?: string;
  includeScreenshot?: boolean;
  includeDOM?: boolean;
  confidence?: number;
  timeout?: number;
}

export async function execute(cmd: CommandPayload, ctx: RunnerContext): Promise<RunResult> {
  ctx.logger.info("AI_ASSERTION handler called", {
    cmdId: cmd.id,
    verb: cmd.verb,
    hasArgs: !!cmd.args,
    args: cmd.args
  });

  // Add detailed logging of the raw args
  ctx.logger.debug("AI_ASSERTION raw args", {
    argsType: typeof cmd.args,
    argsKeys: cmd.args ? Object.keys(cmd.args) : [],
    argsStringified: JSON.stringify(cmd.args),
    fullCommand: JSON.stringify(cmd)
  });

  const args = cmd.args as unknown as AIAssertionArgs;

  try {
    // Validate assertion
    if (!args.assertion || typeof args.assertion !== "string") {
      throw new Error("assertion is required and must be a string");
    }

    const includeScreenshot = args.includeScreenshot !== false; // Default true
    const includeDOM = args.includeDOM !== false; // Default true
    // const confidenceThreshold = args.confidence || 0.8; // Currently unused, but kept for future enhancements
    // const timeout = args.timeout || 10000; // Currently unused, but kept for future enhancements

    // Interpolate variables in assertion and context
    const assertion = ctx.interpolateString(args.assertion, {});
    const context = args.context ? ctx.interpolateString(args.context, {}) : undefined;

    // Prepare LLM context
    const llmContext: Record<string, unknown> = {
      assertion,
      userContext: context,
    };

    // Add screenshot if requested
    if (includeScreenshot) {
      const screenshot = await ctx.page.screenshot({
        fullPage: false // Current viewport only for performance
      });
      const screenshotBase64 = screenshot.toString('base64');
      llmContext['screenshot'] = screenshotBase64;
    }

    // Add DOM context if requested
    if (includeDOM) {
      // Get a simplified DOM representation
      const domContent = await ctx.page.evaluate(() => {
        // Helper to get relevant attributes
        const getRelevantAttrs = (el: Element): Record<string, string> => {
          const attrs: Record<string, string> = {};
          const relevant = ["id", "class", "href", "src", "alt", "title", "placeholder", "value", "type", "name", "role", "aria-label"];

          for (const attr of relevant) {
            const value = el.getAttribute(attr);
            if (value) attrs[attr] = value;
          }
          return attrs;
        };

        // Recursively build simplified DOM tree
        const buildDomTree = (el: Element, depth: number = 0): any => {
          if (depth > 5) return null; // Limit depth

          const node: any = {
            tag: el.tagName.toLowerCase(),
            attrs: getRelevantAttrs(el),
          };

          // Add text content for leaf nodes
          if (el.children.length === 0) {
            const text = el.textContent?.trim();
            if (text) node.text = text;
          }

          // Add visible children
          const children = [];
          for (const child of Array.from(el.children)) {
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

      llmContext['dom'] = domContent;
    }

    // Add current URL for context
    const currentUrl = ctx.page.url();
    llmContext['currentUrl'] = currentUrl;

    // Create backend client
    const backendClient = createBackendClient(ctx.logger);

    // Prepare the request - only include screenshot if it exists
    const aiAssertRequest: {
      html: string;
      screenshot?: string;
      assertion: string;
      viewport?: any;
      highlightSelector?: string;
    } = {
      html: await ctx.page.content(),
      assertion,
    };

    // Only add screenshot if it was captured
    if (llmContext['screenshot']) {
      aiAssertRequest.screenshot = llmContext['screenshot'] as string;
    }

    ctx.logger.info("Sending AI assertion request", {
      assertion,
      hasScreenshot: !!aiAssertRequest.screenshot,
      url: currentUrl
    });

    // Make the actual backend call
    let result;
    try {
      const backendResponse = await backendClient.aiAssert(aiAssertRequest);

      // Map backend response to expected format
      result = {
        passed: backendResponse.passed,
        confidence: backendResponse.confidence || 0.9,
        reasoning: backendResponse.reasoningPath,
        evidence: undefined, // Backend doesn't return evidence yet
      };

      ctx.logger.info("AI assertion response received", {
        passed: result.passed,
        reasoning: result.reasoning
      });
    } catch (error) {
      // Handle backend errors gracefully
      ctx.logger.error("AI assertion backend call failed", { error });
      return {
        id: cmd.id,
        verb: cmd.verb,
        status: "error",
        error: `AI assertion service error: ${error instanceof Error ? error.message : String(error)}`,
      };
    }

    // Check if assertion passed
    if (!result.passed) {
      return {
        id: cmd.id,
        verb: cmd.verb,
        status: "error",
        error: `AI assertion failed: ${result.reasoning || "Assertion did not pass"}`,
        store: {
          confidence: result.confidence,
          reasoning: result.reasoning,
          evidence: result.evidence,
        },
      };
    }

    // Log successful assertion
    ctx.logger.info("AI assertion passed", {
      assertion,
      confidence: result.confidence,
      reasoning: result.reasoning,
    });

    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "passed",
      store: {
        confidence: result.confidence,
        reasoning: result.reasoning,
        evidence: result.evidence,
      },
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    ctx.logger.error("AI_ASSERTION failed", { error: errorMessage, args });

    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "error",
      error: errorMessage,
    };
  }
}
