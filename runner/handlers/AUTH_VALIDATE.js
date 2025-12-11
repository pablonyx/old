/**
 * AUTH_VALIDATE handler - validates if cached auth context is still valid
 */

export async function handler(cmd, ctx) {
  const { log, page } = ctx;

  // Get auth validation parameters
  const loginStartUrl = cmd.loginStartUrl || process.env.LOGIN_START_URL;
  const expectedRedirectUrl = cmd.expectedRedirectUrl || process.env.EXPECTED_REDIRECT_URL;
  const authContext = process.env.AUTH_CONTEXT;
  const waitTime = cmd.waitTime || 5000; // Default 5 second wait

  log('AUTH_VALIDATE: Starting auth validation', {
    hasAuthContext: !!authContext,
    loginStartUrl,
    expectedRedirectUrl,
    currentUrl: page.url()
  });

  // If no auth context, validation fails (need to run auth module)
  if (!authContext) {
    log('AUTH_VALIDATE: No auth context found, auth module needs to run');
    return {
      id: cmd.id,
      actionId: cmd.id,
      status: 'passed',
      store: {
        authValid: false,
        reason: 'no_auth_context'
      }
    };
  }

  // If no validation URLs configured, skip validation
  if (!loginStartUrl || !expectedRedirectUrl) {
    log('AUTH_VALIDATE: Missing validation URLs, skipping validation', {
      hasLoginStartUrl: !!loginStartUrl,
      hasExpectedRedirectUrl: !!expectedRedirectUrl
    });
    return {
      id: cmd.id,
      actionId: cmd.id,
      status: 'passed',
      store: {
        authValid: true,
        reason: 'no_validation_urls'
      }
    };
  }

  try {
    // Navigate to login start URL
    log('AUTH_VALIDATE: Navigating to login start URL', { loginStartUrl });
    await page.goto(loginStartUrl, {
      waitUntil: 'domcontentloaded',
      timeout: 30000
    });

    // Wait for potential redirects
    log(`AUTH_VALIDATE: Waiting ${waitTime}ms for potential redirects`);
    await page.waitForTimeout(waitTime);

    // Check current URL
    const currentUrl = page.url();
    log('AUTH_VALIDATE: Checking redirect', {
      currentUrl,
      expectedRedirectUrl
    });

    // Check if we were redirected to the expected URL (partial match)
    const authValid = currentUrl.includes(expectedRedirectUrl);

    if (authValid) {
      log('AUTH_VALIDATE: Auth context is valid, redirected to expected URL');
      return {
        id: cmd.id,
        actionId: cmd.id,
        status: 'passed',
        store: {
          authValid: true,
          currentUrl,
          expectedUrl: expectedRedirectUrl
        }
      };
    } else {
      log('AUTH_VALIDATE: Auth context is invalid, not redirected to expected URL');
      return {
        id: cmd.id,
        actionId: cmd.id,
        status: 'passed',
        store: {
          authValid: false,
          currentUrl,
          expectedUrl: expectedRedirectUrl,
          reason: 'incorrect_redirect'
        }
      };
    }
  } catch (error) {
    log('AUTH_VALIDATE: Error during validation', { error: error.message });
    return {
      id: cmd.id,
      actionId: cmd.id,
      status: 'error',
      error: error.message,
      store: {
        authValid: false,
        reason: 'validation_error'
      }
    };
  }
}
