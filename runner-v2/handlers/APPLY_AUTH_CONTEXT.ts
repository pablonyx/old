import type { CommandPayload, RunResult, RunnerError } from "../core/protocol.js";
import { RunnerErrorCode } from "../core/protocol.js";
import type { RunnerContext } from "../core/context.js";

export const verb = 'APPLY_AUTH_CONTEXT';

interface AuthContext {
  cookies?: Array<{
    name: string;
    value: string;
    domain?: string;
    path?: string;
    expires?: number;
    httpOnly?: boolean;
    secure?: boolean;
    sameSite?: 'Strict' | 'Lax' | 'None';
  }>;
  localStorage?: Record<string, string>;
  sessionStorage?: Record<string, string>;
}

export async function execute(cmd: CommandPayload, ctx: RunnerContext): Promise<RunResult> {
  const { cookies, localStorage, sessionStorage } = cmd.args as AuthContext;

  try {
    ctx.logger.info('Applying auth context to browser');

    // Apply cookies if provided
    if (cookies && cookies.length > 0) {
      ctx.logger.info(`Applying ${cookies.length} cookies`);
      await ctx.page.context().addCookies(cookies);
    }

    // Apply localStorage if provided
    if (localStorage && Object.keys(localStorage).length > 0) {
      ctx.logger.info(`Applying ${Object.keys(localStorage).length} localStorage items`);
      await ctx.page.evaluate((storage: Record<string, string>) => {
        Object.entries(storage).forEach(([key, value]) => {
          try {
            window.localStorage.setItem(key, value);
          } catch (e) {
            console.error(`Failed to set localStorage item ${key}:`, e);
          }
        });
      }, localStorage);
    }

    // Apply sessionStorage if provided
    if (sessionStorage && Object.keys(sessionStorage).length > 0) {
      ctx.logger.info(`Applying ${Object.keys(sessionStorage).length} sessionStorage items`);
      await ctx.page.evaluate((storage: Record<string, string>) => {
        Object.entries(storage).forEach(([key, value]) => {
          try {
            window.sessionStorage.setItem(key, value);
          } catch (e) {
            console.error(`Failed to set sessionStorage item ${key}:`, e);
          }
        });
      }, sessionStorage);
    }

    const currentUrl = ctx.page.url();

    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "passed",
      store: {
        success: true,
        appliedCookies: cookies?.length || 0,
        appliedLocalStorage: Object.keys(localStorage || {}).length,
        appliedSessionStorage: Object.keys(sessionStorage || {}).length,
        currentUrl,
      }
    };
  } catch (error: any) {
    ctx.logger.error(`Failed to apply auth context: ${error.message}`);
    const runnerError: RunnerError = {
      code: RunnerErrorCode.SCRIPT_ERROR,
      message: `Failed to apply auth context: ${error.message}`,
      details: {
        error: error.message,
      }
    };
    throw runnerError;
  }
}
