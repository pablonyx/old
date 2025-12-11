import type { CommandPayload, RunResult } from "../core/protocol.js";
import type { RunnerContext } from "../core/context.js";
import type { BrowserDriver } from "../core/browserDriver.js";

export const verb = "OPEN_TAB";

interface OpenTabArgs {
  url?: string;
  switchTo?: boolean;
}

export async function execute(
  cmd: CommandPayload,
  ctx: RunnerContext & { browserDriver?: BrowserDriver }
): Promise<RunResult> {
  const args = cmd.args as unknown as OpenTabArgs;

  try {
    if (!ctx.browserDriver) {
      throw new Error("BrowserDriver not available in context");
    }

    // Open new tab
    const tabId = await ctx.browserDriver.openTab();

    // Switch to the new tab if requested
    if (args.switchTo !== false) {
      ctx.browserDriver.setCurrentTab(tabId);
    }

    // Navigate to URL if provided
    if (args.url) {
      // Security check: Disallow file:// URLs
      if (args.url.toLowerCase().startsWith("file://")) {
        throw new Error("Navigation to file:// URLs is not allowed for security reasons");
      }

      // Security check: Validate against allowed hostnames if configured
      if (process.env['ALLOWED_HOSTNAMES']) {
        const allowedHostnames = process.env['ALLOWED_HOSTNAMES'].split(',').map(h => h.trim().toLowerCase());
        try {
          const urlObj = new URL(args.url);
          const hostname = urlObj.hostname.toLowerCase();

          if (!allowedHostnames.some(allowed => {
            // Support wildcards like *.example.com
            if (allowed.startsWith('*.')) {
              const domain = allowed.substring(2);
              return hostname === domain || hostname.endsWith('.' + domain);
            }
            return hostname === allowed;
          })) {
            throw new Error(`Hostname '${hostname}' is not in the allowed list: ${allowedHostnames.join(', ')}`);
          }
        } catch (e) {
          if (e instanceof TypeError) {
            throw new Error(`Invalid URL: ${args.url}`);
          }
          throw e;
        }
      }

      const page = ctx.browserDriver.getPage(tabId);
      if (!page) {
        throw new Error(`Failed to get page for tab ${tabId}`);
      }
      await page.goto(args.url);
      await ctx.waitDomSettle();
    }

    ctx.logger.info(`Opened new tab ${tabId}`, {
      url: args.url,
      switchedTo: args.switchTo !== false,
    });

    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "passed",
      store: {
        tabId,
        totalTabs: ctx.browserDriver.getTabIds().length,
      },
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    ctx.logger.error("OPEN_TAB failed", { error: errorMessage, args });

    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "error",
      error: errorMessage,
    };
  }
}
