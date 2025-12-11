import {
  findElement,
  isElementVisible,
  isElementEnabled,
  getElementInfo
} from './element-selector-utilities.js';

export const command = 'CLICK';

function resolve(text, vars) {
  return text.replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k] || '');
}

export async function handler(cmd, ctx) {
  console.log('info', 'Starting CLICK command', { selector: cmd.selector });

  const resolvedSelector = resolve(cmd.selector, ctx.vars);
  console.log('debug', 'Resolved selector', { original: cmd.selector, resolved: resolvedSelector });

  try {
    // Use centralized element finding logic
    console.log('debug', 'Finding element', { selector: resolvedSelector, cache: !!cmd.cache });
    const result = await findElement(ctx.page, resolvedSelector, cmd.cache, {
      timeout: 5000,
      waitForSelector: false,
      log: console.log
    });

    if (!result.found) {
      console.log('warn', 'Element not found', {
        selector: cmd.selector,
        resolvedSelector,
        triedFallback: !!cmd.cache
      });
      return ctx.createErrorResponse(cmd, 'element_not_found',
        `Element not found: ${cmd.selector}`, {
          selector: cmd.selector,
          resolvedSelector: resolvedSelector,
          pageUrl: ctx.page.url(),
          suggestion: 'Check if the selector is correct and the element exists on the page',
          triedFallback: !!cmd.cache,
          fallbackAttempted: result.usedFallback
        });
    }

    const { element, selector: actualSelector, usedFallback, selectorType } = result;
    console.log('debug', 'Element found', {
      actualSelector,
      usedFallback,
      selectorType
    });

    // Check if element is visible
    console.log('debug', 'Checking element visibility');
    const isVisible = await isElementVisible(element);
    if (!isVisible) {
      console.log('warn', 'Element not visible', { actualSelector });
      return ctx.createErrorResponse(cmd, 'element_not_visible',
        `Element exists but is not visible: ${actualSelector}`, {
          selector: cmd.selector,
          actualSelector,
          pageUrl: ctx.page.url(),
          suggestion: 'Element might be hidden, covered by another element, or outside viewport',
          usedFallback,
          selectorType
        });
    }

    // Check if element is enabled
    console.log('debug', 'Checking if element is enabled');
    const isEnabled = await isElementEnabled(element);
    if (!isEnabled) {
      console.log('warn', 'Element is disabled', { actualSelector });
      return ctx.createErrorResponse(cmd, 'element_disabled',
        `Element is disabled and cannot be clicked: ${actualSelector}`, {
          selector: cmd.selector,
          actualSelector,
          pageUrl: ctx.page.url(),
          suggestion: 'Element is disabled. Check if there are conditions that need to be met first',
          usedFallback,
          selectorType
        });
    }

    // Get element information for logging
    console.log('debug', 'Getting element info');
    const elementInfo = await getElementInfo(element);
    console.log('debug', 'Element details', elementInfo);

    // Perform the click
    console.log('info', 'Performing click', {
      selector: actualSelector,
      delay: cmd.delay ?? 0,
      force: cmd.force ?? false
    });
    await element.click({
      delay: cmd.delay ?? 0,
      // elementHandle.click doesn't support `force` – add a tiny hack if you
      // really need to bypass the hit-test:
      // force && await element.evaluate(el => el.click());
    });

    console.log('info',
      `Successfully clicked element: ${actualSelector}${usedFallback ? ` (using ${selectorType} fallback)` : ''}`,
      elementInfo
    );

    // Handle press enter if specified
    if (cmd.pressEnter) {
      console.log('debug', 'Pressing Enter after click');
      await ctx.page.keyboard.press('Enter');
      console.log('info', 'Pressed Enter after click');
    }

    return {
      id: cmd.id,
      actionId: cmd.id,
      status: 'passed',
      elementInfo,
      usedFallback,
      selectorType,
      actualSelector
    };

  } catch (err) {
    console.log('error', 'Error during CLICK operation', {
      error: err.message,
      selector: cmd.selector
    });

    // Use getElementInfo to provide detailed context even on error
    let elementInfo = null;
    // if (result?.element) {
    //   try {
    //     console.log('debug', 'Attempting to get element info for error context');
    //     elementInfo = await getElementInfo(result.element);
    //   } catch (infoErr) {
    //     console.log('debug', 'Failed to get element info', { error: infoErr.message });
    //   }
    // }

    const errorContext = {
      selector: cmd.selector,
      actualSelector: result?.selector || resolvedSelector,
      resolvedSelector,
      pageUrl: ctx.page.url(),
      errorType: err.name || 'Unknown',
      suggestion: getClickErrorSuggestion(err.message),
      usedFallback: result?.usedFallback || false,
      selectorType: result?.selectorType || 'primary',
      triedFallback: !!cmd.cache,
      elementInfo
    };

    console.log('error', 'CLICK failed', {
      selector: cmd.selector,
      actualSelector: result?.selector || resolvedSelector,
      error: err.message,
      stack: err.stack,
      usedFallback: result?.usedFallback || false
    });

    return ctx.createErrorResponse(cmd, 'click_failed', err.message, errorContext);
  }
}

function getClickErrorSuggestion(errorMessage) {
  if (errorMessage.includes('timeout')) {
    return 'Element took too long to become clickable. Try increasing timeout or check if page is still loading.';
  }
  if (errorMessage.includes('not visible')) {
    return 'Element is not visible. Check if it\'s hidden, covered, or outside viewport.';
  }
  if (errorMessage.includes('not attached')) {
    return 'Element was removed from DOM during interaction. Page might have refreshed or element was dynamically removed.';
  }
  if (errorMessage.includes('intercepted')) {
    return 'Click was intercepted by another element. There might be an overlay, modal, or another element covering the target.';
  }
  return 'Check if the selector is correct and the element is interactive.';
}
