import { PageContext } from '../../browser/PageContext';
import { StepResult, StepResultBuilder } from '../StepResult';

export const command = 'TYPE';

export async function handler(cmd: any, ctx: PageContext): Promise<StepResult> {
  const resolvedSelector = ctx.resolveTemplate(cmd.selector);
  const text = cmd.text || cmd.value || '';

  try {
    // Find element
    const result = await ctx.elementFinder.findElement(
      resolvedSelector,
      cmd.cache,
      {
        timeout: 3000,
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
          actualSelector: result.selector,
          pageUrl: ctx.getUrl(),
          suggestion: 'Check if the selector is correct and the input element exists on the page',
          triedFallback: !!cmd.cache,
          fallbackAttempted: result.usedFallback,
        }
      );
    }

    const { element, selector: actualSelector, usedFallback } = result;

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
          suggestion: 'Input element might be hidden or outside viewport',
          usedFallback,
        }
      );
    }

    // Check if editable
    const isEditable = await element.evaluate((el: any) => {
      if (!el) return false;
      if (el.disabled || el.readOnly) return false;
      if (el.isContentEditable) return true;
      return /^(INPUT|TEXTAREA|SELECT)$/i.test(el.tagName);
    });

    if (!isEditable) {
      return StepResultBuilder.error(
        cmd.id,
        'element_not_editable',
        `Element is not editable: ${actualSelector}`,
        {
          selector: cmd.selector,
          actualSelector,
          pageUrl: ctx.getUrl(),
          suggestion: 'Element might be disabled, readonly, or not an input/textarea element',
          usedFallback,
        }
      );
    }

    // Get element info
    const elementInfo = await ctx.elementFinder.getElementInfo(element);

    // Clear content if needed
    if (cmd.replaceContent !== false) {
      await element.selectText?.();
      // Fallback for older Playwright versions
      if (!element.selectText) {
        await element.click({ clickCount: 3 });
      }
    }

    // Type text
    await element.type(text, {
      delay: cmd.delay || 0,
    });

    // Handle press enter
    if (cmd.pressEnter) {
      await ctx.page.keyboard.press('Enter');

      // Try form submission if no navigation
      const oldUrl = ctx.getUrl();
      await ctx.page.waitForNavigation({ timeout: 500 }).catch(() => {});

      if (ctx.getUrl() === oldUrl) {
        await ctx.evaluate(
          (el: any) => {
            const form = el.closest('form');
            if (form) {
              const ev = new Event('submit', { bubbles: true, cancelable: true });
              if (form.dispatchEvent(ev)) {
                form.requestSubmit?.() || form.submit();
              }
            }
          },
          element
        );
      }
    }

    return StepResultBuilder.success(cmd.id, {
      elementInfo,
      typedText: text,
      usedFallback,
      actualSelector,
      selectorType: result.selectorType,
    });
  } catch (err) {
    const error = err as Error;
    return StepResultBuilder.error(
      cmd.id,
      'type_failed',
      error.message,
      {
        selector: cmd.selector,
        actualSelector: resolvedSelector,
        text: text.slice(0, 100),
        pageUrl: ctx.getUrl(),
        errorType: error.name || 'Unknown',
        suggestion: getTypeErrorSuggestion(error.message),
      }
    );
  }
}

function getTypeErrorSuggestion(errorMessage: string): string {
  if (errorMessage.includes('timeout')) {
    return 'Element took too long to become ready for typing. Check if page is still loading.';
  }
  if (errorMessage.includes('not attached')) {
    return 'Element was removed from DOM during typing. Page might have refreshed or element was dynamically removed.';
  }
  if (errorMessage.includes('not editable')) {
    return "Element is not editable. Check if it's an input/textarea and not disabled or readonly.";
  }
  if (errorMessage.includes('not visible')) {
    return "Element is not visible. Check if it's hidden or outside viewport.";
  }
  return 'Check if the selector points to a valid input element that can receive text.';
}
