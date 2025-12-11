import type { CommandPayload, RunResult } from "../core/protocol.js";
import type { RunnerContext } from "../core/context.js";

export const verb = 'GET_BROWSER_CONTEXT';

export async function execute(cmd: CommandPayload, ctx: RunnerContext): Promise<RunResult> {
  const logger = ctx.logger;
  const page = ctx.page;

  logger.info('GET_BROWSER_CONTEXT: Capturing current browser context');

  try {
    // Get cookies from browser context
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

    const browserContext = {
      cookies,
      localStorage: storageData.localStorage,
      sessionStorage: storageData.sessionStorage,
      savedAt: new Date().toISOString()
    };

    logger.info('GET_BROWSER_CONTEXT: Context captured', {
      cookieCount: cookies.length,
      localStorageKeys: Object.keys(storageData.localStorage).length,
      sessionStorageKeys: Object.keys(storageData.sessionStorage).length
    });

    // Return the context in the store
    return {
      id: cmd.id,
      verb: cmd.verb,
      status: 'passed',
      store: {
        browserContext: browserContext
      }
    };
  } catch (error) {
    logger.error('GET_BROWSER_CONTEXT: Failed to capture browser context', { error });
    return {
      id: cmd.id,
      verb: cmd.verb,
      status: 'error',
      error: error instanceof Error ? error.message : String(error)
    };
  }
}
