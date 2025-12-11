import type { CommandPayload, RunResult, RunnerError } from "../core/protocol.js";
import { RunnerErrorCode } from "../core/protocol.js";
import type { RunnerContext } from "../core/context.js";
import { validateNavigationUrl, shouldSkipUrlValidation } from "../utils/urlValidator.js";
import { handleChallenge } from "../core/challengeHandler.js";
import { detectChallenge } from "../core/pageGuards.js";

export const verb = "NAVIGATE";

interface NavigateArgs {
  url: string;
  waitUntil?: "load" | "domcontentloaded" | "networkidle";
  timeout?: number;
}

export async function execute(cmd: CommandPayload, ctx: RunnerContext): Promise<RunResult> {
  const args = cmd.args as unknown as NavigateArgs;

  try {
    // Validate required args
    if (!args.url) {
      throw new Error("url is required");
    }

    // Interpolate variables in URL
    const url = ctx.interpolateString(args.url, {});

    // Validate URL to prevent navigation to broken/localhost links
    if (!shouldSkipUrlValidation()) {
      const validation = validateNavigationUrl(url);
      if (!validation.isValid) {
        ctx.logger.warn("[NAVIGATE] URL validation failed", {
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

    // Navigate to the URL
    await ctx.page.goto(url, {
      waitUntil: args.waitUntil || "load",
      timeout: args.timeout || 30000,
    });

    // Check for challenges after navigation
    const detection = await detectChallenge(ctx.page);
    if (detection.detected) {
      ctx.logger.info(`[NAVIGATE] ${detection.type} challenge detected`, {
        type: detection.type,
        details: detection.details
      });

      // Handle the challenge
      const handled = await handleChallenge(ctx.page, detection, {
        maxWaitTime: 30000,
        checkInterval: 1000,
        retryCount: 0 // Don't retry within handler, let navigation handler retry
      });

      if (!handled.handled) {
        // Special handling for different challenge types
        if (detection.type === 'cloudflare-access') {
          ctx.logger.warn('[NAVIGATE] Cloudflare Access requires authentication', {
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
            code: RunnerErrorCode.NAVIGATION_BLOCKED,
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

    // Note: Redis navigation status reporting removed as it's not part of runner-v2 context

    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "passed",
      store: {
        navigatedUrl: finalUrl,
        url: finalUrl,  // Add multiple fields for compatibility
        currentUrl: finalUrl
      },
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    ctx.logger.error("Navigate failed", { error: errorMessage, args });

    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "error",
      error: errorMessage,
    };
  }
}
