export async function handler(cmd, ctx) {
  const { cookies, localStorage, sessionStorage } = cmd;

  try {
    ctx.log('Applying auth context to browser');

    // Apply cookies if provided
    if (cookies && cookies.length > 0) {
      ctx.log(`Applying ${cookies.length} cookies`);
      await ctx.page.context().addCookies(cookies);
    }

    // Apply localStorage if provided
    if (localStorage && Object.keys(localStorage).length > 0) {
      ctx.log(`Applying ${Object.keys(localStorage).length} localStorage items`);
      await ctx.page.evaluate((storage) => {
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
      ctx.log(`Applying ${Object.keys(sessionStorage).length} sessionStorage items`);
      await ctx.page.evaluate((storage) => {
        Object.entries(storage).forEach(([key, value]) => {
          try {
            window.sessionStorage.setItem(key, value);
          } catch (e) {
            console.error(`Failed to set sessionStorage item ${key}:`, e);
          }
        });
      }, sessionStorage);
    }

    // Report current URL to Redis for validation
    const currentUrl = ctx.page.url();
    if (ctx.redis) {
      await ctx.redis.set(
        `session:${ctx.sessionId}:current_url`,
        currentUrl,
        'EX',
        300 // 5 minutes
      );
    }

    return ctx.createSuccessResponse(cmd, {
      success: true,
      appliedCookies: cookies?.length || 0,
      appliedLocalStorage: Object.keys(localStorage || {}).length,
      appliedSessionStorage: Object.keys(sessionStorage || {}).length,
      currentUrl,
    });
  } catch (error) {
    ctx.log(`Failed to apply auth context: ${error.message}`);
    return ctx.createErrorResponse(
      cmd,
      'AUTH_CONTEXT_FAILED',
      `Failed to apply auth context: ${error.message}`,
      {
        error: error.message,
      }
    );
  }
}
