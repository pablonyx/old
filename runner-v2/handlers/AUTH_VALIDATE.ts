import type { CommandPayload, RunResult } from "../core/protocol.js";
import type { RunnerContext } from "../core/context.js";

export const verb = 'AUTH_VALIDATE';

interface AuthValidateArgs {
  loginStartUrl?: string;
  expectedRedirectUrl?: string;
  waitTime?: number;
}

export async function execute(cmd: CommandPayload, ctx: RunnerContext): Promise<RunResult> {
  const args = cmd.args as AuthValidateArgs;
  const logger = ctx.logger;
  const page = ctx.page;

  // Get auth validation parameters
  const loginStartUrl = args.loginStartUrl || process.env['LOGIN_START_URL'];
  const expectedRedirectUrl = args.expectedRedirectUrl || process.env['EXPECTED_REDIRECT_URL'];
  const authContext = process.env['AUTH_CONTEXT'];
  const waitTime = args.waitTime || 5000; // Default 5 second wait

  logger.info('AUTH_VALIDATE: Starting auth validation', {
    hasAuthContext: !!authContext,
    loginStartUrl,
    expectedRedirectUrl,
    currentUrl: page.url()
  });

  // If no auth context, validation fails (need to run auth module)
  if (!authContext) {
    logger.info('AUTH_VALIDATE: No auth context found, auth module needs to run');
    return {
      id: cmd.id,
      verb: cmd.verb,
      status: 'passed',
      store: {
        authValid: false,
        reason: 'no_auth_context'
      }
    };
  }

  // If no validation URLs configured, skip validation
  if (!loginStartUrl || !expectedRedirectUrl) {
    logger.warn('AUTH_VALIDATE: Missing validation URLs, skipping validation', {
      hasLoginStartUrl: !!loginStartUrl,
      hasExpectedRedirectUrl: !!expectedRedirectUrl
    });
    return {
      id: cmd.id,
      verb: cmd.verb,
      status: 'passed',
      store: {
        authValid: true,
        reason: 'no_validation_urls'
      }
    };
  }

  try {
    // Navigate to login start URL
    logger.info('AUTH_VALIDATE: Navigating to login start URL', { loginStartUrl });
    await page.goto(loginStartUrl, {
      waitUntil: 'domcontentloaded',
      timeout: 30000
    });

    // Wait for potential redirects
    logger.info(`AUTH_VALIDATE: Waiting ${waitTime}ms for potential redirects`);
    await page.waitForTimeout(waitTime);

    // Check current URL
    const currentUrl = page.url();
    logger.info('AUTH_VALIDATE: Checking redirect', {
      currentUrl,
      expectedRedirectUrl
    });

    // Check if we were redirected to the expected URL (partial match)
    const authValid = currentUrl.includes(expectedRedirectUrl);

    if (authValid) {
      logger.info('AUTH_VALIDATE: Auth context is valid, redirected to expected URL');
      return {
        id: cmd.id,
        verb: cmd.verb,
        status: 'passed',
        store: {
          authValid: true,
          currentUrl,
          expectedUrl: expectedRedirectUrl
        }
      };
    } else {
      logger.info('AUTH_VALIDATE: Auth context is invalid, not redirected to expected URL');
      return {
        id: cmd.id,
        verb: cmd.verb,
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
    logger.error('AUTH_VALIDATE: Error during validation', { error });
    return {
      id: cmd.id,
      verb: cmd.verb,
      status: 'error',
      error: error instanceof Error ? error.message : String(error),
      store: {
        authValid: false,
        reason: 'validation_error'
      }
    };
  }
}
