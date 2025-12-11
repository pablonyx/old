import {
  findElement,
  isElementVisible,
  isElementEnabled,
  getElementInfo
} from './element-selector-utilities.js';
import {
  sendCacheUpdate,
  createCacheFromElement
} from './cache-utilities.js';

export const command = 'CLICK';

function resolve(text, vars) {
  return text.replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k] || '');
}

export async function handler(cmd, ctx) {
  console.log('info', 'Starting CLICK command', {
    selector: cmd.selector,
    targetDescription: cmd.targetDescription
  });

  // Smart wait before clicking (skip for single step runs)
  await ctx.smartWait({ skipSmartWait: cmd.skipSmartWait });

  // Handle AI agent case where targetDescription is provided instead of selector
  let selector = cmd.selector;
  let isUsingTargetDescription = false;

  if (!selector && cmd.targetDescription) {
    console.log('info', 'No selector provided, using targetDescription to find element', {
      targetDescription: cmd.targetDescription
    });

    // Use FIND_ELEMENTS logic to locate the element
    const elements = await findElementsByDescription(ctx.page, cmd.targetDescription);

    if (elements.length === 0) {
      console.log('error', 'No elements found matching targetDescription', {
        targetDescription: cmd.targetDescription
      });
      return ctx.createErrorResponse(cmd, 'element_not_found',
        `No elements found matching description: ${cmd.targetDescription}`, {
          targetDescription: cmd.targetDescription,
          pageUrl: ctx.page.url(),
          suggestion: 'Check if the element description is accurate and the element exists on the page'
        });
    }

    // Use the first (best scoring) element and get its selector
    const element = elements[0];
    selector = await buildSmartSelector(ctx.page, element);
    isUsingTargetDescription = true;

    console.log('info', 'Found element using targetDescription', {
      targetDescription: cmd.targetDescription,
      selector: selector,
      elementCount: elements.length
    });
  }

  const resolvedSelector = resolve(selector, ctx.vars);
  console.log('debug', 'Resolved selector', { original: selector, resolved: resolvedSelector });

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

    // Enrich cache if empty or if we used a fallback
    if (cmd.stepId && (!cmd.cache || Object.keys(cmd.cache).length === 0 || usedFallback)) {
      const enrichedCache = await createCacheFromElement(element, actualSelector);
      if (enrichedCache) {
        sendCacheUpdate(ctx, cmd.stepId, enrichedCache);
      }
    }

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

// Add helper functions from FIND_ELEMENTS
async function findElementsByDescription(page, description) {
  const lowerDesc = description.toLowerCase();

  // Search for elements that match the description
  return await page.$$eval('*', (elements, desc) => {
    const matches = [];
    const descLower = desc.toLowerCase();

    for (const el of elements) {
      // Skip invisible elements
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' ||
          style.opacity === '0' || el.offsetWidth === 0 || el.offsetHeight === 0) {
        continue;
      }

      let score = 0;

      // Helper to safely convert to lowercase
      const safe = (v) => (typeof v === 'string' ? v.toLowerCase() : '');

      // Check text content
      const text = safe(el.textContent || '');
      if (text.includes(descLower)) score += 3;

      // Check placeholder
      if (safe(el.placeholder).includes(descLower)) score += 5;

      // Check aria-label
      if (safe(el.getAttribute('aria-label')).includes(descLower)) score += 5;

      // Check label association
      if (el.id) {
        const label = document.querySelector(`label[for="${el.id}"]`);
        if (label && safe(label.textContent).includes(descLower)) score += 5;
      }

      // Check data-testid
      if (safe(el.getAttribute('data-testid')).includes(descLower)) score += 4;

      // Check type for inputs
      if (el.tagName === 'INPUT' && safe(el.type).includes(descLower)) score += 2;

      // Check button/link text
      if ((el.tagName === 'BUTTON' || el.tagName === 'A') && text.includes(descLower)) score += 4;

      // Special handling for button-related terms
      if (descLower.includes('button') && el.tagName === 'BUTTON') score += 3;
      if (descLower.includes('link') && el.tagName === 'A') score += 3;
      if (descLower.includes('submit') && el.type === 'submit') score += 4;

      if (score > 0) {
        matches.push({ element: el, score });
      }
    }

    // Sort by score and return top matches
    return matches
      .sort((a, b) => b.score - a.score)
      .slice(0, 5)
      .map(m => m.element);
  }, lowerDesc);
}

async function buildSmartSelector(page, elementHandle) {
  return await page.evaluate(el => {
    // Prefer data-testid
    if (el.getAttribute('data-testid')) {
      return `[data-testid='${el.getAttribute('data-testid')}']`;
    }

    // Use ID if available
    if (el.id) {
      return `#${el.id}`;
    }

    // Use unique class combination
    if (el.className) {
      const classes = el.className.split(' ').filter(c => c.trim());
      if (classes.length > 0) {
        const selector = '.' + classes.join('.');
        if (document.querySelectorAll(selector).length === 1) {
          return selector;
        }
      }
    }

    // Use aria-label
    if (el.getAttribute('aria-label')) {
      const selector = `[aria-label="${el.getAttribute('aria-label')}"]`;
      if (document.querySelectorAll(selector).length === 1) {
        return selector;
      }
    }

    // Fallback to tag + attributes
    let selector = el.tagName.toLowerCase();

    // Add type for inputs
    if (el.type && el.tagName === 'INPUT') {
      selector += `[type="${el.type}"]`;
    }

    // Add name if exists
    if (el.name) {
      selector += `[name="${el.name}"]`;
    }

    // If still not unique, add parent context
    if (document.querySelectorAll(selector).length > 1) {
      const parent = el.parentElement;
      if (parent && parent.tagName !== 'BODY' && parent.tagName !== 'HTML') {
        const parentTag = parent.tagName.toLowerCase();
        const parentClass = parent.className ? '.' + parent.className.split(' ')[0] : '';
        selector = `${parentTag}${parentClass} > ${selector}`;
      }
    }

    return selector;
  }, elementHandle);
}
