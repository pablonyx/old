import type { Page } from "playwright";

export interface DomSettleOptions {
  timeout?: number;
  idleTime?: number;
}

/**
 * Wait for DOM to settle by monitoring mutations and network activity
 * Ported from Stagehand's implementation
 */
export async function waitForDomSettle(
  _page: Page,
  _options: DomSettleOptions = {},
): Promise<void> {
  // TODO: DOM settle implementation is currently disabled.
  // The original implementation monitored DOM mutations and animations but was
  // replaced with a simpler approach. Implement proper DOM settling when needed
  // for AI_NL context - see Stagehand's implementation for reference.
}


/**
 * Wait for a specific element to stop changing
 */
export async function waitForElementStable(
  page: Page,
  selector: string,
  options: { timeout?: number; checkInterval?: number } = {},
): Promise<void> {
  const { timeout = 5000, checkInterval = 100 } = options;
  const startTime = Date.now();

  let previousHTML = "";
  let stableCount = 0;
  const requiredStableChecks = 3;

  while (Date.now() - startTime < timeout) {
    try {
      const element = await page.$(selector);
      if (!element) {
        throw new Error(`Element not found: ${selector}`);
      }

      const currentHTML = await element.evaluate((el) => el.outerHTML);

      if (currentHTML === previousHTML) {
        stableCount++;
        if (stableCount >= requiredStableChecks) {
          return;
        }
      } else {
        stableCount = 0;
        previousHTML = currentHTML;
      }

      await page.waitForTimeout(checkInterval);
    } catch (error) {
      throw new Error(`Element stability check failed: ${String(error)}`);
    }
  }

  throw new Error(`Element did not stabilize within ${timeout}ms`);
}
