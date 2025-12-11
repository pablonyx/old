import { PageContext } from '../../browser/PageContext';
import { StepResult, StepResultBuilder } from '../StepResult';

export const command = 'CLICK';

export async function handler(cmd: any, ctx: PageContext): Promise<StepResult> {
  const resolvedSelector = ctx.resolveTemplate(cmd.selector);

  try {
    // Find element
    const result = await ctx.elementFinder.findElement(
      resolvedSelector,
      cmd.cache,
      {
        timeout: 5000,
        waitForSelector: false,
        log: ctx.log,
      }
    );

    if (!result.found || !result.element) {
      return StepResultBuilder.error(
        cmd.id,
        'element_not_found',
        `Element not found: ${cmd.selector}`,
        {
          selector: cmd.selector,
          resolvedSelector,
          pageUrl: ctx.getUrl(),
          suggestion: 'Check if the selector is correct and the element exists on the page',
          triedFallback: !!cmd.cache,
          fallbackAttempted: result.usedFallback,
        }
      );
    }

    const { element, selector: actualSelector, usedFallback, selectorType } = result;

    // Check visibility
    const isVisible = await ctx.elementFinder.isElementVisible(element);
    if (!isVisible) {
      return StepResultBuilder.error(
        cmd.id,
        'element_not_visible',
        `Element exists but is not visible: ${actualSelector}`,
        {
          selector: cmd.selector,
          actualSelector,
          pageUrl: ctx.getUrl(),
          suggestion: 'Element might be hidden, covered by another element, or outside viewport',
          usedFallback,
          selectorType,
        }
      );
    }

    // Check if enabled
    const isEnabled = await ctx.elementFinder.isElementEnabled(element);
    if (!isEnabled) {
      return StepResultBuilder.error(
        cmd.id,
        'element_disabled',
        `Element is disabled and cannot be clicked: ${actualSelector}`,
        {
          selector: cmd.selector,
          actualSelector,
          pageUrl: ctx.getUrl(),
          suggestion: 'Element is disabled. Check if there are conditions that need to be met first',
          usedFallback,
          selectorType,
        }
      );
    }

    // Get element info
    const elementInfo = await ctx.elementFinder.getElementInfo(element);

    // Perform click
    await element.click({
      delay: cmd.delay ?? 0,
      button: cmd.button,
      clickCount: cmd.clickCount,
    });

    // Handle press enter if specified
    if (cmd.pressEnter) {
      await ctx.page.keyboard.press('Enter');
    }

    return StepResultBuilder.success(cmd.id, {
      elementInfo,
      usedFallback,
      selectorType,
      actualSelector,
    });
  } catch (err) {
    const error = err as Error;
    return StepResultBuilder.error(
      cmd.id,
      'click_failed',
      error.message,
      {
        selector: cmd.selector,
        actualSelector: resolvedSelector,
        pageUrl: ctx.getUrl(),
        errorType: error.name || 'Unknown',
        suggestion: getClickErrorSuggestion(error.message),
      }
    );
  }
}

function getClickErrorSuggestion(errorMessage: string): string {
  if (errorMessage.includes('timeout')) {
    return 'Element took too long to become clickable. Try increasing timeout or check if page is still loading.';
  }
  if (errorMessage.includes('not visible')) {
    return "Element is not visible. Check if it's hidden, covered, or outside viewport.";
  }
  if (errorMessage.includes('not attached')) {
    return 'Element was removed from DOM during interaction. Page might have refreshed or element was dynamically removed.';
  }
  if (errorMessage.includes('intercepted')) {
    return 'Click was intercepted by another element. There might be an overlay, modal, or another element covering the target.';
  }
  return 'Check if the selector is correct and the element is interactive.';
}
