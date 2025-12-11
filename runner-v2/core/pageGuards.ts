import type { Page } from "playwright";

export interface ChallengeDetection {
  type: 'cloudflare' | 'clerk' | 'cloudflare-access' | 'generic' | null;
  detected: boolean;
  details?: string;
}

/**
 * Check if page is blocked by CAPTCHA or unusual activity message
 */
export async function isBlocked(page: Page): Promise<boolean> {
  try {
    // Check for visible block indicators
    const visibleBlockers = await page.locator('text=/unusual activity|verify you are human|access denied|blocked|forbidden/i').filter({ hasText: /.+/ }).first();
    if (await visibleBlockers.isVisible().catch(() => false)) {
      return true;
    }

    // Check for CAPTCHA forms (not just hidden badges)
    const captchaForm = await page.locator('form[action*="captcha"], iframe[src*="captcha"][title*="captcha"]').first();
    if (await captchaForm.isVisible().catch(() => false)) {
      return true;
    }

    return false;
  } catch (error) {
    console.error('[PageGuards] Error checking for blocks:', error);
    return false;
  }
}

/**
 * Check for Perplexity-specific blocks
 */
export async function isPerplexityBlocked(page: Page): Promise<boolean> {
  try {
    const perplexityBlock = await page.$('text=/VPN|unusual traffic|automated behavior/i');
    const captchaFrame = await page.$('iframe[src*="hcaptcha.com"], iframe[src*="recaptcha"]');
    return perplexityBlock !== null || captchaFrame !== null;
  } catch (error) {
    console.error('[PageGuards] Error checking Perplexity blocks:', error);
    return false;
  }
}

/**
 * Detect Cloudflare challenge page
 */
export async function detectCloudflareChallenge(page: Page): Promise<ChallengeDetection> {
  try {
    // Check for Cloudflare challenge elements
    const challengeSelectors = [
      '.cf-browser-verification',
      '#cf-content',
      'div[class*="cf-challenge"]',
      'form[id="challenge-form"]',
      'script[src*="/cdn-cgi/challenge-platform"]',
      'iframe[src*="turnstile"]',
      'iframe[src*="hcaptcha.com"]',
      'div[data-sitekey]'
    ];

    for (const selector of challengeSelectors) {
      const element = await page.$(selector);
      if (element) {
        // Check if it's Cloudflare Access (different from bot challenge)
        const isAccess = await page.$('text=/Cloudflare Access/i') !== null ||
                        await page.$('input[name="cf_access_email"]') !== null;

        if (isAccess) {
          return {
            type: 'cloudflare-access',
            detected: true,
            details: 'Cloudflare Access login required'
          };
        }

        return {
          type: 'cloudflare',
          detected: true,
          details: 'Cloudflare challenge detected'
        };
      }
    }

    // Check for "Checking your browser" text
    const checkingText = await page.$('text=/Checking your browser|Verificando seu navegador|Vérification de votre navigateur/i');
    if (checkingText) {
      return {
        type: 'cloudflare',
        detected: true,
        details: 'Cloudflare browser check in progress'
      };
    }

    // Check URL for challenge paths
    const url = page.url();
    if (url.includes('/cdn-cgi/challenge')) {
      return {
        type: 'cloudflare',
        detected: true,
        details: 'Cloudflare challenge URL detected'
      };
    }

    return { type: null, detected: false };
  } catch (error) {
    console.error('[PageGuards] Error detecting Cloudflare challenge:', error);
    return { type: null, detected: false };
  }
}

/**
 * Detect Clerk CAPTCHA or bot protection
 */
export async function detectClerkChallenge(page: Page): Promise<ChallengeDetection> {
  try {
    // Check for Clerk CAPTCHA elements
    const clerkSelectors = [
      '#clerk-captcha',
      'div[data-clerk-captcha]',
      '.cl-captcha-container',
      'iframe[src*="clerk"][title*="captcha"]'
    ];

    for (const selector of clerkSelectors) {
      const element = await page.$(selector);
      if (element && await element.isVisible().catch(() => false)) {
        return {
          type: 'clerk',
          detected: true,
          details: 'Clerk CAPTCHA detected'
        };
      }
    }

    // Check for Clerk error messages about bot detection
    const errorMessages = [
      'text=/bot.*detected|suspicious.*activity|automated.*behavior/i',
      'text=/Please complete the CAPTCHA/i',
      'text=/verify.*human/i'
    ];

    for (const selector of errorMessages) {
      const element = await page.$(selector);
      if (element) {
        // Check if it's within a Clerk component
        const parent = await element.evaluateHandle(el => {
          let current = el.parentElement;
          while (current) {
            if (current.className && current.className.includes('cl-')) {
              return current;
            }
            current = current.parentElement;
          }
          return null;
        });

        if (parent) {
          return {
            type: 'clerk',
            detected: true,
            details: 'Clerk bot protection triggered'
          };
        }
      }
    }

    return { type: null, detected: false };
  } catch (error) {
    console.error('[PageGuards] Error detecting Clerk challenge:', error);
    return { type: null, detected: false };
  }
}

/**
 * Check if cf_clearance cookie is set (indicates Cloudflare challenge passed)
 */
export async function hasCloudflareToken(page: Page): Promise<boolean> {
  try {
    const cookies = await page.context().cookies();
    return cookies.some(cookie => cookie.name === 'cf_clearance');
  } catch (error) {
    console.error('[PageGuards] Error checking for cf_clearance cookie:', error);
    return false;
  }
}

/**
 * Combined challenge detection
 */
export async function detectChallenge(page: Page): Promise<ChallengeDetection> {
  // Check Cloudflare first (more common)
  const cloudflare = await detectCloudflareChallenge(page);
  if (cloudflare.detected) {
    return cloudflare;
  }

  // Check Clerk
  const clerk = await detectClerkChallenge(page);
  if (clerk.detected) {
    return clerk;
  }

  // Check generic blocks
  const blocked = await isBlocked(page);
  if (blocked) {
    return {
      type: 'generic',
      detected: true,
      details: 'Generic CAPTCHA or block detected'
    };
  }

  return { type: null, detected: false };
}
