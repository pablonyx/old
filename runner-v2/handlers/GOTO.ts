import type { CommandPayload, RunResult, RunnerError } from "../core/protocol.js";
import { RunnerErrorCode } from "../core/protocol.js";
import type { RunnerContext } from "../core/context.js";
import { mapErrorToRunnerError } from "../core/errorMapper.js";
import { validateNavigationUrl, shouldSkipUrlValidation } from "../utils/urlValidator.js";
import { handleChallenge } from "../core/challengeHandler.js";
import { detectChallenge } from "../core/pageGuards.js";

export const verb = "GOTO";

interface GotoArgs {
  url: string;
  waitUntil?: "load" | "domcontentloaded" | "networkidle";
  timeout?: number;
}

export async function execute(cmd: CommandPayload, ctx: RunnerContext): Promise<RunResult> {
  const args = cmd.args as unknown as GotoArgs;

  ctx.logger.info("[GOTO] Navigation requested", {
    url: args.url,
    waitUntil: args.waitUntil,
    timeout: args.timeout,
    cmdId: cmd.id
  });

  try {
    // Validate required args
    if (!args.url) {
      const error: RunnerError = {
        code: RunnerErrorCode.INVALID_ARGUMENT,
        message: "url is required",
        details: {
          verb: "GOTO",
          suggestion: "Provide a 'url' argument",
        },
      };
      throw error;
    }

    // Interpolate variables in URL
    const url = ctx.interpolateString(args.url, {});

    ctx.logger.info("[GOTO] URL after interpolation", {
      originalUrl: args.url,
      interpolatedUrl: url,
      currentPageUrl: ctx.page.url(),
      timestamp: new Date().toISOString()
    });

    // Validate URL to prevent navigation to broken/localhost links
    if (!shouldSkipUrlValidation()) {
      const validation = validateNavigationUrl(url);
      if (!validation.isValid) {
        ctx.logger.warn("[GOTO] URL validation failed", {
          url,
          reason: validation.reason,
          suggestion: validation.suggestion
        });

        const error: RunnerError = {
          code: RunnerErrorCode.NAVIGATION_BLOCKED,
          message: validation.reason || "URL validation failed",
          details: {
            url,
            reason: validation.reason,
            suggestion: validation.suggestion || "Please check the URL and try again",
            hint: "Set SKIP_URL_VALIDATION=true to bypass this check"
          },
        };
        throw error;
      }
    }


    // Security check: Validate against allowed hostnames if configured
    if (process.env['ALLOWED_HOSTNAMES']) {
      const allowedHostnames = process.env['ALLOWED_HOSTNAMES'].split(',').map(h => h.trim().toLowerCase());
      try {
        const urlObj = new URL(url);
        const hostname = urlObj.hostname.toLowerCase();

        if (!allowedHostnames.some(allowed => {
          // Support wildcards like *.example.com
          if (allowed.startsWith('*.')) {
            const domain = allowed.substring(2);
            return hostname === domain || hostname.endsWith('.' + domain);
          }
          return hostname === allowed;
        })) {
          const error: RunnerError = {
            code: RunnerErrorCode.NAVIGATION_BLOCKED,
            message: `Hostname '${hostname}' is not in the allowed list: ${allowedHostnames.join(', ')}`,
            details: {
              url,
              hostname,
              allowedHostnames,
              suggestion: "Use a URL with an allowed hostname",
            },
          };
          throw error;
        }
      } catch (e) {
        if (e instanceof TypeError) {
          // Invalid URL
          const error: RunnerError = {
            code: RunnerErrorCode.INVALID_ARGUMENT,
            message: `Invalid URL: ${url}`,
            details: {
              url,
              suggestion: "Provide a valid URL",
            },
          };
          throw error;
        }
        throw e;
      }
    }

    // Navigate to the URL
    ctx.logger.info("[GOTO] Starting navigation", { url, waitUntil: args.waitUntil || "load" });

    await ctx.page.goto(url, {
      waitUntil: args.waitUntil || "load",
      timeout: args.timeout || 30000,
    });

    ctx.logger.info("[GOTO] Navigation completed", {
      url,
      finalUrl: ctx.page.url(),
      title: await ctx.page.title()
    });

    // Check for challenges after navigation
    const detection = await detectChallenge(ctx.page);
    if (detection.detected) {
      ctx.logger.info(`[GOTO] ${detection.type} challenge detected`, {
        type: detection.type,
        details: detection.details
      });

      // Handle the challenge
      const handled = await handleChallenge(ctx.page, detection, {
        maxWaitTime: 30000,
        checkInterval: 1000,
        retryCount: 0 // Don't retry within handler
      });

      if (!handled.handled) {
        // Special handling for different challenge types
        if (detection.type === 'cloudflare-access') {
          ctx.logger.warn('[GOTO] Cloudflare Access requires authentication', {
            url: ctx.page.url()
          });
          // Don't fail the navigation, just log it
        } else if (detection.type === 'clerk') {
          const error: RunnerError = {
            code: RunnerErrorCode.CAPTCHA_REQUIRED,
            message: 'Clerk CAPTCHA detected - cannot proceed automatically',
            details: {
              url,
              challengeType: 'clerk',
              suggestion: 'Enable stealth mode or provide captchaToken',
              hint: handled.error
            },
          };
          throw error;
        } else {
          const error: RunnerError = {
            code: RunnerErrorCode.CHALLENGE_DETECTED,
            message: `${detection.type} challenge could not be resolved`,
            details: {
              url,
              challengeType: detection.type,
              error: handled.error
            },
          };
          throw error;
        }
      }
    }

    // Wait for DOM to settle
    await ctx.waitDomSettle();

    const finalUrl = ctx.page.url();
    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "passed",
      ...args,
      store: {
        navigatedUrl: finalUrl,
        url: finalUrl,  // Add multiple fields for compatibility
        currentUrl: finalUrl
      },
    };
  } catch (error) {
    // If it's already a RunnerError, use it directly
    if (error && typeof error === 'object' && 'code' in error && 'message' in error) {
      const runnerError = error as RunnerError;
      ctx.logger.error("GOTO failed", {
        error: runnerError.message,
        code: runnerError.code,
        args
      });

      return {
        id: cmd.id,
        verb: cmd.verb,
        status: "error",
        error: runnerError.message,
        errorDetails: runnerError,
      };
    }

    // Otherwise map the error
    const errorMessage = error instanceof Error ? error.message : String(error);
    const runnerError = mapErrorToRunnerError(error, {
      verb: "GOTO",
      ...args,
    });

    ctx.logger.error("GOTO failed", {
      error: errorMessage,
      code: runnerError.code,
      args
    });

    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "error",
      error: errorMessage,
      errorDetails: runnerError,
    };
  }
}
