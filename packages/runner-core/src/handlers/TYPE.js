import {
  findElement,
  isElementVisible,
  isElementEnabled,
  getElementInfo
} from './element-selector-utilities.js';

export const command = 'TYPE';

export async function handler(cmd, ctx) {
  // Log immediately to ensure handler is being called
  try {
    ctx.log('debug', 'TYPE handler started', {
      cmdId: cmd.id,
      selector: cmd.selector,
      hasText: !!cmd.text,
      hasValue: !!cmd.value,
      hasContext: !!ctx,
      hasPage: !!ctx?.page
    });
  } catch (logErr) {
    console.error('Failed to log at handler start:', logErr);
  }

  // Always log to console as fallback
  console.error('[TYPE Handler Debug]', {
    cmdId: cmd.id,
    selector: cmd.selector,
    textLength: (cmd.text || cmd.value || '').length,
    hasContext: !!ctx,
    hasPage: !!ctx?.page,
    timestamp: new Date().toISOString()
  });

  // Validate context
  if (!ctx || typeof ctx.log !== 'function') {
    console.error('Invalid context provided to TYPE handler');
    return {
      id: cmd.id,
      actionId: cmd.id,
      status: 'failed',
      error: 'Invalid context: missing log function'
    };
  }

  if (!ctx.page) {
    ctx.log('error', 'No page object in context');
    return ctx.createErrorResponse(cmd, 'no_page', 'No page object available in context');
  }

  let selector;
  try {
    selector = cmd.selector.replace(/\{\{(\w+)\}\}/g, (_, k) => ctx.vars?.[k] || '');
  } catch (err) {
    ctx.log('error', 'Failed to process selector template', {
      error: err.message,
      selector: cmd.selector
    });
    return ctx.createErrorResponse(cmd, 'selector_template_error',
      `Failed to process selector template: ${err.message}`);
  }

  const text = cmd.text || cmd.value || '';

  // Log if text is empty
  if (!text && text !== 0) {
    ctx.log('warn', 'TYPE command received with empty text', {
      selector: cmd.selector,
      text: cmd.text,
      value: cmd.value
    });
  }

  try {
    ctx.log('info', `Attempting to type text into element: ${selector}`, {
      textLength: text.length,
      text: text.slice(0, 50) + (text.length > 50 ? '...' : '')
    });

    // Use centralized element finder
    const findResult = await findElement(ctx.page, selector, cmd.cache, {
      timeout: 3000,
      waitForSelector: false,
      log: ctx.log
    });

    if (!findResult.found || !findResult.element) {
      ctx.log('error', 'Element not found after all attempts', {
        selector: cmd.selector,
        actualSelector: findResult.selector,
        pageUrl: ctx.page.url(),
        triedFallback: findResult.usedFallback,
        error: findResult.error?.message
      });
      return ctx.createErrorResponse(cmd, 'element_not_found',
        `Element not found: ${cmd.selector}${findResult.usedFallback ? ' (fallback also failed)' : ''}`, {
          selector: cmd.selector,
          actualSelector: findResult.selector,
          pageUrl: ctx.page.url(),
          suggestion: 'Check if the selector is correct and the input element exists on the page',
          triedFallback: !!cmd.cache,
          fallbackAttempted: findResult.usedFallback
        });
    }

    const element = findResult.element;
    const actualSelector = findResult.selector;
    const usedFallback = findResult.usedFallback;

    // Check if element is visible using centralized utility
    ctx.log('debug', 'Checking element visibility', { selector: actualSelector });
    const isVisible = await isElementVisible(element);

    if (!isVisible) {
      ctx.log('error', 'Element exists but is not visible', {
        selector: cmd.selector,
        actualSelector: actualSelector,
        pageUrl: ctx.page.url(),
        usedFallback
      });
      return ctx.createErrorResponse(cmd, 'element_not_visible',
        `Element exists but is not visible: ${actualSelector}`, {
          selector: cmd.selector,
          actualSelector: actualSelector,
          pageUrl: ctx.page.url(),
          suggestion: 'Input element might be hidden or outside viewport',
          usedFallback
        });
    }

    // Check if element is editable
    ctx.log('debug', 'Checking element editability', { selector: actualSelector });
    const isEditable = await element.evaluate(el => {
      if (!el) return false;
      if (el.disabled || el.readOnly) return false;
      if (el.isContentEditable) return true;
      return /^(INPUT|TEXTAREA|SELECT)$/i.test(el.tagName);
    }).catch((err) => {
      ctx.log('warn', 'Failed to check element editability', { error: err.message });
      return false;
    });

    if (!isEditable) {
      ctx.log('error', 'Element is not editable', {
        selector: cmd.selector,
        actualSelector: actualSelector,
        pageUrl: ctx.page.url(),
        usedFallback
      });
      return ctx.createErrorResponse(cmd, 'element_not_editable',
        `Element is not editable: ${actualSelector}`, {
          selector: cmd.selector,
          actualSelector: actualSelector,
          pageUrl: ctx.page.url(),
          suggestion: 'Element might be disabled, readonly, or not an input/textarea element',
          usedFallback
        });
    }

    // Get element information using centralized utility
    const elementInfo = await getElementInfo(element);
    if (elementInfo) {
      ctx.log('info', `Target element details:`, elementInfo);
    }

    // Handle different typing modes
    if (cmd.replaceContent !== false) {
      ctx.log('debug', 'Clearing existing content before typing');

      try {
        if (typeof element.selectText === 'function') {
          // Playwright method
          ctx.log('debug', 'Using Playwright selectText() method');
          await element.selectText();
        } else {
          // Puppeteer fallback
          ctx.log('debug', 'Using Puppeteer keyboard shortcut fallback');
          await element.focus();
          const isMac = process.platform === 'darwin';
          const modifier = isMac ? 'Meta' : 'Control';
          await ctx.page.keyboard.down(modifier);
          await ctx.page.keyboard.press('KeyA');
          await ctx.page.keyboard.up(modifier);
        }
        ctx.log('debug', 'Successfully cleared content');
      } catch (err) {
        ctx.log('error', 'Failed to clear content', { error: err.message });
        throw err;
      }
    }

    // Type the text with optional delay
    ctx.log('debug', 'Starting to type text', {
      textLength: text.length,
      delay: cmd.delay || 0
    });

    try {
      await element.type(text, {
        delay: cmd.delay || 0
      });
    } catch (typeErr) {
      ctx.log('error', 'Failed to type text into element', {
        error: typeErr.message,
        selector: actualSelector,
        textLength: text.length
      });
      throw typeErr;
    }

    ctx.log('info', `Successfully typed text into element: ${actualSelector}${usedFallback ? ' (using fallback)' : ''}`, {
      charactersTyped: text.length,
      previousValue: elementInfo?.value,
      newText: text.slice(0, 50) + (text.length > 50 ? '...' : '')
    });
    ctx.log('info', `The text i typed is: ${text}`);

    // Handle press Enter if specified
    if (cmd.pressEnter) {
      const oldURL = ctx.page.url();
      await ctx.page.keyboard.press('Enter');
      ctx.log('info', 'Pressed Enter after typing');

      // Wait briefly for navigation; ignore timeout
      await ctx.page.waitForNavigation({ timeout: 500 }).catch((err) => {
        ctx.log('debug', 'Navigation wait timed out or failed (expected for non-navigating forms)', {
          error: err.message
        });
      });

      if (ctx.page.url() === oldURL) {
        ctx.log('debug', 'No navigation detected, attempting form submission fallback');
        // Fallback – dispatch submit on the nearest form
        const formSubmitted = await ctx.page.evaluate(e => {
          const form = e.closest('form');
          if (form) {
            const ev = new Event('submit', { bubbles: true, cancelable: true });
            const notCancelled = form.dispatchEvent(ev);
            if (notCancelled) {
              if (form.requestSubmit) form.requestSubmit();
              else form.submit();
              return true;
            }
            return false;
          }
          return null;
        }, element).catch((err) => {
          ctx.log('warn', 'Failed to submit form', { error: err.message });
          return false;
        });

        if (formSubmitted === true) {
          ctx.log('info', 'Triggered form submission');
        } else if (formSubmitted === false) {
          ctx.log('warn', 'Form submission was cancelled by event handler');
        } else {
          ctx.log('debug', 'No form found to submit');
        }
      } else {
        ctx.log('info', 'Page navigated after Enter press');
      }
    }

    return {
      id: cmd.id,
      actionId: cmd.id,
      status: 'passed',
      elementInfo,
      typedText: text,
      usedFallback,
      actualSelector,
      selectorType: findResult.selectorType
    };

  } catch (err) {
    // Ensure we always have error details
    const errorMessage = err?.message || String(err);
    const errorStack = err?.stack || 'No stack trace available';

    // Always log to console as fallback
    console.error('[TYPE] Handler failed:', {
      error: errorMessage,
      stack: errorStack,
      cmdId: cmd.id,
      selector: cmd.selector
    });

    const errorContext = {
      selector: cmd.selector,
      actualSelector: selector || cmd.selector,
      text: text.slice(0, 100),
      pageUrl: await ctx.page?.url().catch(() => 'unknown'),
      errorType: err?.name || 'Unknown',
      errorMessage: errorMessage,
      suggestion: getTypeErrorSuggestion(errorMessage),
      usedFallback: false,
      triedFallback: !!cmd.cache
    };

    ctx.log('error', 'TYPE failed', {
      selector: cmd.selector,
      actualSelector: selector || cmd.selector,
      text: text.slice(0, 100),
      error: errorMessage,
      stack: errorStack
    });

    return ctx.createErrorResponse(cmd, 'type_failed', errorMessage, errorContext);
  }
}

function getTypeErrorSuggestion(errorMessage) {
  if (errorMessage.includes('timeout')) {
    return 'Element took too long to become ready for typing. Check if page is still loading.';
  }
  if (errorMessage.includes('not attached')) {
    return 'Element was removed from DOM during typing. Page might have refreshed or element was dynamically removed.';
  }
  if (errorMessage.includes('not editable')) {
    return 'Element is not editable. Check if it\'s an input/textarea and not disabled or readonly.';
  }
  if (errorMessage.includes('not visible')) {
    return 'Element is not visible. Check if it\'s hidden or outside viewport.';
  }
  return 'Check if the selector points to a valid input element that can receive text.';
}
