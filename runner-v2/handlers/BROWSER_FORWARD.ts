import type { CommandPayload, RunResult } from "../core/protocol.js";
import type { RunnerContext } from "../core/context.js";

export const verb = "BROWSER_FORWARD";

interface BrowserForwardArgs {
  timeout?: number;
}

export async function execute(cmd: CommandPayload, ctx: RunnerContext): Promise<RunResult> {
  const args = cmd.args as unknown as BrowserForwardArgs;

  try {
    const timeout = args.timeout || 10000;
    const currentUrl = ctx.page.url();

    ctx.logger.info("Navigating forward in browser history", {
      currentUrl,
      timeout,
    });

    // Go forward in browser history
    await ctx.page.goForward({
      timeout,
      waitUntil: "domcontentloaded",
    });

    // Wait for DOM to settle
    await ctx.waitDomSettle();

    // Get new page info
    const newUrl = ctx.page.url();
    const title = await ctx.page.title();

    ctx.logger.info("Browser forward navigation completed", {
      fromUrl: currentUrl,
      toUrl: newUrl,
      title,
    });

    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "passed",
      store: {
        previousUrl: currentUrl,
        currentUrl: newUrl,
        url: newUrl,  // Add for compatibility
        pageTitle: title,
      },
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);

    // Check if it's because there's no history to go forward to
    if (errorMessage.includes("no history") || errorMessage.includes("cannot go forward")) {
      ctx.logger.warn("Cannot go forward - no browser history", { currentUrl: ctx.page.url() });
      return {
        id: cmd.id,
        verb: cmd.verb,
        status: "error",
        error: "Cannot go forward - no next page in browser history",
      };
    }

    ctx.logger.error("BROWSER_FORWARD failed", { error: errorMessage, args });

    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "error",
      error: errorMessage,
    };
  }
}
