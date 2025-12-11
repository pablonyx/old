import type { CommandPayload, RunResult } from "../core/protocol.js";
import type { RunnerContext } from "../core/context.js";

export const verb = "WAIT_FOR_URL";

interface WaitForUrlArgs {
  pattern: string;
  matchType?: "exact" | "contains" | "regex" | "startsWith" | "endsWith";
  timeout?: number;
  waitUntil?: "load" | "domcontentloaded" | "networkidle";
}

export async function execute(cmd: CommandPayload, ctx: RunnerContext): Promise<RunResult> {
  const args = cmd.args as unknown as WaitForUrlArgs;

  try {
    // Validate pattern
    if (!args.pattern) {
      throw new Error("pattern is required");
    }

    const matchType = args.matchType || "contains";
    const timeout = args.timeout || 30000;
    const waitUntil = args.waitUntil || "load";

    // Interpolate variables in pattern
    const pattern = ctx.interpolateString(args.pattern, {});

    // Create URL matcher function
    const urlMatches = (url: string): boolean => {
      switch (matchType) {
        case "exact":
          return url === pattern;
        case "contains":
          return url.includes(pattern);
        case "regex":
          try {
            const regex = new RegExp(pattern);
            return regex.test(url);
          } catch {
            throw new Error(`Invalid regex pattern: ${pattern}`);
          }
        case "startsWith":
          return url.startsWith(pattern);
        case "endsWith":
          return url.endsWith(pattern);
        default:
          throw new Error(`Invalid matchType: ${matchType}`);
      }
    };

    // Check if current URL already matches
    const currentUrl = ctx.page.url();
    if (urlMatches(currentUrl)) {
      ctx.logger.info("Current URL already matches pattern", {
        url: currentUrl,
        pattern,
        matchType
      });

      return {
        id: cmd.id,
        verb: cmd.verb,
        status: "passed",
        store: {
          matchedUrl: currentUrl,
          waitTime: 0,
        },
      };
    }

    // Wait for navigation with URL check
    const startTime = Date.now();

    try {
      await ctx.page.waitForURL((url) => urlMatches(url.toString()), {
        timeout,
        waitUntil,
      });
    } catch (error) {
      // If timeout, provide helpful error message
      if (error instanceof Error && error.message.includes("Timeout")) {
        const finalUrl = ctx.page.url();
        throw new Error(
          `Timeout waiting for URL to match pattern "${pattern}" (matchType: ${matchType}). ` +
          `Current URL: "${finalUrl}"`
        );
      }
      throw error;
    }

    const finalUrl = ctx.page.url();
    const waitTime = Date.now() - startTime;

    ctx.logger.info("URL matched pattern", {
      pattern,
      matchType,
      url: finalUrl,
      waitTime,
    });

    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "passed",
      store: {
        matchedUrl: finalUrl,
        waitTime,
      },
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    ctx.logger.error("WAIT_FOR_URL failed", { error: errorMessage, args });

    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "error",
      error: errorMessage,
    };
  }
}
