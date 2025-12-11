// Handler for AUTH_SAVE_CONTEXT command
// This handler saves the current browser context (cookies, localStorage, sessionStorage)
// for reuse in subsequent test runs

export const command = 'AUTH_SAVE_CONTEXT';

export async function handler(cmd, ctx) {
  const page = ctx.page;

  ctx.log('AUTH_SAVE_CONTEXT: Saving browser context after auth module execution');

  try {
    // Get cookies
    const cookies = await page.context().cookies();

    // Get localStorage and sessionStorage
    const storageData = await page.evaluate(() => {
      const localStorage = {};
      const sessionStorage = {};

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

    ctx.log('AUTH_SAVE_CONTEXT: Context prepared', {
      cookieCount: cookies.length,
      localStorageKeys: Object.keys(storageData.localStorage).length,
      sessionStorageKeys: Object.keys(storageData.sessionStorage).length
    });

    // Return the context in the response so the backend can save it
    return {
      status: 'passed',
      cmd,
      error: null,
      // Store the context data
      store: {
        saved: true,
        browserContext: context
      }
    };
  } catch (error) {
    ctx.log('AUTH_SAVE_CONTEXT: Failed to save browser context', { error: error.message });
    return {
      status: 'error',
      cmd,
      error: error.message || 'Failed to save browser context',
      store: {
        saved: false,
        reason: 'save_error'
      }
    };
  }
}
