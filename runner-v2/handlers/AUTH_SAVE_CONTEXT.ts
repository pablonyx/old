import type { CommandPayload, RunResult } from "../core/protocol.js";
import type { RunnerContext } from "../core/context.js";

export const verb = 'AUTH_SAVE_CONTEXT';

export async function execute(cmd: CommandPayload, ctx: RunnerContext): Promise<RunResult> {
  const logger = ctx.logger;
  const page = ctx.page;

  logger.info('AUTH_SAVE_CONTEXT: Saving browser context after auth module execution');

  try {
    logger.info('AUTH_SAVE_CONTEXT: Saving browser context for auth module');

    // Get cookies
    const cookies = await page.context().cookies();

    // Get localStorage and sessionStorage
    const storageData = await page.evaluate(() => {
      const localStorage: Record<string, string> = {};
      const sessionStorage: Record<string, string> = {};

      // Save localStorage
      for (let i = 0; i < window.localStorage.length; i++) {
        const key = window.localStorage.key(i);
        if (key) {
          localStorage[key] = window.localStorage.getItem(key) || '';
        }
      }

      // Save sessionStorage
      for (let i = 0; i < window.sessionStorage.length; i++) {
        const key = window.sessionStorage.key(i);
        if (key) {
          sessionStorage[key] = window.sessionStorage.getItem(key) || '';
        }
      }

      return { localStorage, sessionStorage };
    });

    const context = {
      cookies,
      localStorage: storageData.localStorage,
      sessionStorage: storageData.sessionStorage,
      savedAt: new Date().toISOString()
    };

    logger.info('AUTH_SAVE_CONTEXT: Context prepared', {
      cookieCount: cookies.length,
      localStorageKeys: Object.keys(storageData.localStorage).length,
      sessionStorageKeys: Object.keys(storageData.sessionStorage).length
    });
    logger.info(
      JSON.stringify(cookies)
    )

    // Return the context in the store so the backend can save it
    return {
      id: cmd.id,
      verb: cmd.verb,
      status: 'passed',
      store: {
        saved: true,
        browserContext: context
      }
    };
  } catch (error) {
    logger.error('AUTH_SAVE_CONTEXT: Failed to save browser context', { error });
    return {
      id: cmd.id,
      verb: cmd.verb,
      status: 'error',
      error: error instanceof Error ? error.message : String(error),
      store: {
        saved: false,
        reason: 'save_error'
      }
    };
  }
}
