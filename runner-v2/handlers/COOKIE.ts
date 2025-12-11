import type { CommandPayload, RunResult } from "../core/protocol.js";
import type { RunnerContext } from "../core/context.js";

export const verb = "COOKIE";

interface CookieArgs {
  action: "set" | "get" | "delete" | "clear";
  name?: string;
  value?: string;
  domain?: string;
  path?: string;
  secure?: boolean;
  httpOnly?: boolean;
  sameSite?: "Strict" | "Lax" | "None";
  storeVariable?: string;
}

export async function execute(cmd: CommandPayload, ctx: RunnerContext): Promise<RunResult> {
  const args = cmd.args as unknown as CookieArgs;

  try {
    switch (args.action) {
      case "set": {
        if (!args.name) {
          throw new Error("Cookie name is required for set action");
        }

        const cookieName = ctx.interpolateString(args.name, {});
        const cookieValue = args.value ? ctx.interpolateString(args.value, {}) : "";

        const cookie: any = {
          name: cookieName,
          value: cookieValue,
        };

        // Playwright requires either url or domain+path
        if (args.domain) {
          cookie.domain = ctx.interpolateString(args.domain, {});
          cookie.path = args.path ? ctx.interpolateString(args.path, {}) : "/";
        } else {
          // If no domain specified, use current page URL
          cookie.url = ctx.page.url();
        }
        if (args.secure !== undefined) {
          cookie.secure = args.secure;
        }
        if (args.httpOnly !== undefined) {
          cookie.httpOnly = args.httpOnly;
        }
        if (args.sameSite) {
          cookie.sameSite = args.sameSite;
        }

        await ctx.page.context().addCookies([cookie]);

        ctx.logger.info("Cookie set successfully", {
          name: cookieName,
          domain: cookie.domain,
          path: cookie.path,
        });

        return {
          id: cmd.id,
          verb: cmd.verb,
          status: "passed",
          store: {
            message: `Cookie '${cookieName}' set successfully`,
          },
        };
      }

      case "get": {
        if (!args.name) {
          throw new Error("Cookie name is required for get action");
        }

        const cookieName = ctx.interpolateString(args.name, {});
        const cookies = await ctx.page.context().cookies();
        const cookie = cookies.find((c) => c.name === cookieName);

        if (!cookie) {
          throw new Error(`Cookie '${cookieName}' not found`);
        }

        // Store in variable if requested
        if (args.storeVariable) {
          if (!/^[A-Z][A-Z0-9_]*$/.test(args.storeVariable)) {
            throw new Error("storeVariable must be uppercase with underscores (e.g., MY_VARIABLE)");
          }
          ctx.store.set(args.storeVariable, cookie.value);

          // Send variable update event to frontend
          if ((ctx as any).ws && (ctx as any).ws.readyState === 1) { // WebSocket.OPEN
            const variableUpdate = {
              event: 'variable_update',
              data: {
                name: args.storeVariable,
                value: cookie.value,
                type: 'string',
                source: 'cookie',
                timestamp: Date.now(),
                reserved: false
              }
            };
            (ctx as any).ws.send(JSON.stringify(variableUpdate));
            ctx.logger.debug("Sent variable update to frontend", { variable: args.storeVariable });
          }
        }

        ctx.logger.info("Cookie retrieved successfully", {
          name: cookieName,
          storedAs: args.storeVariable,
        });

        return {
          id: cmd.id,
          verb: cmd.verb,
          status: "passed",
          store: {
            cookieValue: cookie.value,
            message: `Cookie '${cookieName}' retrieved successfully`,
            ...(args.storeVariable ? { variables: { [args.storeVariable]: cookie.value } } : {}),
          },
        };
      }

      case "delete": {
        if (!args.name) {
          throw new Error("Cookie name is required for delete action");
        }

        const cookieName = ctx.interpolateString(args.name, {});
        const cookies = await ctx.page.context().cookies();
        const cookiesToKeep = cookies.filter((c) => c.name !== cookieName);

        await ctx.page.context().clearCookies();
        if (cookiesToKeep.length > 0) {
          await ctx.page.context().addCookies(cookiesToKeep);
        }

        ctx.logger.info("Cookie deleted successfully", {
          name: cookieName,
        });

        return {
          id: cmd.id,
          verb: cmd.verb,
          status: "passed",
          store: {
            message: `Cookie '${cookieName}' deleted successfully`,
          },
        };
      }

      case "clear": {
        await ctx.page.context().clearCookies();

        ctx.logger.info("All cookies cleared successfully");

        return {
          id: cmd.id,
          verb: cmd.verb,
          status: "passed",
          store: {
            message: "All cookies cleared successfully",
          },
        };
      }

      default:
        throw new Error(`Unknown cookie action: ${args.action}`);
    }
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    ctx.logger.error("COOKIE operation failed", { error: errorMessage, args });

    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "error",
      error: errorMessage,
    };
  }
}
