import type { CommandPayload, RunResult } from "../core/protocol.js";
import type { RunnerContext } from "../core/context.js";

export const verb = "RELOAD";

interface ReloadArgs {
  hardReload?: boolean;
  waitUntil?: "load" | "domcontentloaded" | "networkidle0" | "networkidle2";
  timeout?: number;
}

export async function execute(cmd: CommandPayload, ctx: RunnerContext): Promise<RunResult> {
  const args = cmd.args as unknown as ReloadArgs;

  try {
    const hardReload = args.hardReload || false;
    const waitUntil = args.waitUntil || "domcontentloaded";
    const timeout = args.timeout || 30000;

    ctx.logger.info("Reloading page", {
      hardReload,
      waitUntil,
      currentUrl: ctx.page.url(),
    });

    // Perform the reload
    await ctx.page.reload({
      waitUntil: waitUntil as any, // Playwright accepts more options than our type
      timeout,
    });

    // Wait for DOM to settle
    await ctx.waitDomSettle();

    // Get page info after reload
    const newUrl = ctx.page.url();
    const title = await ctx.page.title();

    ctx.logger.info("Page reloaded successfully", {
      url: newUrl,
      title,
      hardReload,
    });

    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "passed",
      store: {
        reloadedUrl: newUrl,
        url: newUrl,  // Add for compatibility
        currentUrl: newUrl,
        pageTitle: title,
        hardReload,
      },
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    ctx.logger.error("RELOAD failed", { error: errorMessage, args });

    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "error",
      error: errorMessage,
    };
  }
}
