import type { Page } from "playwright";
import { detectChallenge, hasCloudflareToken, type ChallengeDetection } from "./pageGuards.js";

export interface ChallengeHandlerOptions {
  maxWaitTime?: number; // Maximum time to wait for challenge resolution (ms)
  checkInterval?: number; // How often to check if challenge is resolved (ms)
  retryCount?: number; // Number of times to retry if challenge persists
}

const DEFAULT_OPTIONS: Required<ChallengeHandlerOptions> = {
  maxWaitTime: 30000, // 30 seconds
  checkInterval: 1000, // 1 second
  retryCount: 3
};

/**
 * Wait for Cloudflare challenge to complete
 */
export async function waitForCloudflareChallenge(
  page: Page,
  options: ChallengeHandlerOptions = {}
): Promise<{ resolved: boolean; error?: string }> {
  const opts = { ...DEFAULT_OPTIONS, ...options };

  // Waiting for Cloudflare challenge to resolve

  // Initial wait to let challenge page load
  await page.waitForTimeout(2000);

  try {
    // Wait for navigation or timeout with Promise.race
    await Promise.race([
      page.waitForNavigation({
        timeout: opts.maxWaitTime,
        waitUntil: 'domcontentloaded'
      }).catch(() => null), // Don't fail if no navigation
      page.waitForTimeout(opts.maxWaitTime)
    ]);

    // Check if challenge is still present
    const challenge = await detectChallenge(page);

    if (!challenge.detected || challenge.type !== 'cloudflare') {
      // Challenge resolved
      // Cloudflare challenge resolved

      // Additional check for cf_clearance cookie
      const hasToken = await hasCloudflareToken(page);
      if (hasToken) {
        // cf_clearance cookie detected
      }

      return { resolved: true };
    }

    // Check if page navigated away from challenge
    const currentUrl = page.url();
    if (!currentUrl.includes('/cdn-cgi/') && !currentUrl.includes('challenge')) {
      // Navigated away from challenge page
      return { resolved: true };
    }

    return {
      resolved: false,
      error: `Challenge did not resolve within ${opts.maxWaitTime}ms`
    };

  } catch (error) {
    console.error('[ChallengeHandler] Error during challenge wait:', error);
    return {
      resolved: false,
      error: error instanceof Error ? error.message : String(error)
    };
  }
}

/**
 * Handle any detected challenge with appropriate strategy
 */
export async function handleChallenge(
  page: Page,
  detection: ChallengeDetection,
  options: ChallengeHandlerOptions = {}
): Promise<{ handled: boolean; error?: string }> {
  if (!detection.detected) {
    return { handled: true };
  }

  // Handling challenge

  switch (detection.type) {
    case 'cloudflare':
      const result = await waitForCloudflareChallenge(page, options);
      return result.error
        ? { handled: result.resolved, error: result.error }
        : { handled: result.resolved };

    case 'cloudflare-access':
      // Can't bypass Cloudflare Access without credentials
      // Cloudflare Access detected - requires authentication
      return {
        handled: false,
        error: 'Cloudflare Access authentication required - cannot proceed without credentials'
      };

    case 'clerk':
      // Clerk CAPTCHA requires user interaction or better stealth
      // Clerk CAPTCHA detected - cannot proceed automatically
      return {
        handled: false,
        error: 'Clerk CAPTCHA detected - try enabling stealth mode or providing captchaToken'
      };

    case 'generic':
      // Generic blocks might resolve on their own
      // Generic challenge detected - waiting
      await page.waitForTimeout(5000);

      // Re-check
      const recheck = await detectChallenge(page);
      if (!recheck.detected) {
        return { handled: true };
      }

      return {
        handled: false,
        error: 'Generic challenge persists - manual intervention may be required'
      };

    default:
      return { handled: true };
  }
}

/**
 * Retry navigation with challenge handling
 */
export async function navigateWithChallengeHandling(
  page: Page,
  url: string,
  navigationOptions: Parameters<Page['goto']>[1] = {},
  challengeOptions: ChallengeHandlerOptions = {}
): Promise<{ success: boolean; error?: string }> {
  const opts = { ...DEFAULT_OPTIONS, ...challengeOptions };
  let lastError: string | undefined;

  for (let attempt = 0; attempt <= opts.retryCount; attempt++) {
    try {
      if (attempt > 0) {
        // Retry attempt
        const delay = Math.min(1000 * Math.pow(2, attempt - 1), 8000); // Exponential backoff: 1s, 2s, 4s, max 8s
        await page.waitForTimeout(delay);
      }

      // Navigate to the URL
      await page.goto(url, navigationOptions);

      // Check for challenges
      const detection = await detectChallenge(page);
      if (detection.detected) {
        const handled = await handleChallenge(page, detection, challengeOptions);
        if (!handled.handled) {
          lastError = handled.error;
          continue; // Try again
        }
      }

      // Success!
      return { success: true };

    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
      console.error(`[ChallengeHandler] Navigation attempt ${attempt + 1} failed:`, lastError);
    }
  }

  return {
    success: false,
    error: lastError || 'Navigation failed after all retries'
  };
}
