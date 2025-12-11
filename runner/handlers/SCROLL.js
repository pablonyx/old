import {
  findElement,
  isElementVisible,
  getElementInfo
} from './element-selector-utilities.js';

export const command = 'SCROLL';

function resolve(text, vars) {
  if (!text) return text;
  return text.replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k] || '');
}

export async function handler(cmd, ctx) {
  // Apply defaults for missing fields
  const direction = cmd.direction || 'down';
  const scrollBy = cmd.scrollBy || 'viewport';
  const amount = cmd.amount || 300;
  const behavior = cmd.behavior || 'instant';
  const waitAfter = cmd.waitAfter || 100;

  console.log('info', 'Starting SCROLL command', {
    direction,
    scrollBy,
    amount,
    selector: cmd.selector,
    behavior,
    waitAfter
  });

  const resolvedSelector = resolve(cmd.selector, ctx.vars);
  console.log('debug', 'Resolved selector', { original: cmd.selector, resolved: resolvedSelector });

  try {
    let element = null;
    let elementInfo = null;

    // If a selector is provided, find the element to scroll within
    if (resolvedSelector) {
      console.log('debug', 'Finding container element to scroll', { selector: resolvedSelector });
      const result = await findElement(ctx.page, resolvedSelector, cmd.cache, {
        timeout: 5000,
        waitForSelector: false,
        log: console.log
      });

      if (!result.found) {
        console.log('warn', 'Container element not found', {
          selector: cmd.selector,
          resolvedSelector
        });
        return ctx.createErrorResponse(cmd, 'element_not_found',
          `Container element not found: ${cmd.selector}`, {
            selector: cmd.selector,
            resolvedSelector: resolvedSelector,
            pageUrl: ctx.page.url(),
            suggestion: 'Check if the container selector is correct and the element exists on the page'
          });
      }

      element = result.element;
      elementInfo = await getElementInfo(element);

      // Check if element is visible
      const isVisible = await isElementVisible(element);
      if (!isVisible) {
        console.log('warn', 'Container element not visible', { selector: result.selector });
        return ctx.createErrorResponse(cmd, 'element_not_visible',
          `Container element exists but is not visible: ${result.selector}`, {
            selector: cmd.selector,
            actualSelector: result.selector,
            pageUrl: ctx.page.url(),
            suggestion: 'Container element might be hidden or outside viewport'
          });
      }

      console.log('debug', 'Container element found', {
        actualSelector: result.selector,
        elementInfo
      });
    }

    // Calculate scroll amount
    let scrollX = 0;
    let scrollY = 0;

    // Determine scroll amounts based on direction and scrollBy
    if (scrollBy === 'pixels') {
      switch (direction) {
        case 'down':
          scrollY = amount;
          break;
        case 'up':
          scrollY = -amount;
          break;
        case 'right':
          scrollX = amount;
          break;
        case 'left':
          scrollX = -amount;
          break;
        case 'top':
        case 'bottom':
          // These are handled separately
          break;
      }
    }

    // Execute the scroll
    if (element) {
      // Scroll within the container element
      console.log('info', 'Scrolling within container', {
        direction,
        scrollBy,
        amount
      });

      await element.evaluate((el, { direction, scrollBy, amount, behavior }) => {
        const smooth = behavior === 'smooth';
        const scrollOptions = { behavior: smooth ? 'smooth' : 'instant' };

        if (direction === 'top') {
          el.scrollTo({ top: 0, ...scrollOptions });
        } else if (direction === 'bottom') {
          el.scrollTo({ top: el.scrollHeight, ...scrollOptions });
        } else {
          // Calculate scroll amounts
          let deltaX = 0;
          let deltaY = 0;

          if (scrollBy === 'viewport') {
            // Use container's visible dimensions
            if (direction === 'down') deltaY = el.clientHeight;
            else if (direction === 'up') deltaY = -el.clientHeight;
            else if (direction === 'right') deltaX = el.clientWidth;
            else if (direction === 'left') deltaX = -el.clientWidth;
          } else if (scrollBy === 'pixels') {
            const pixels = amount || 300;
            if (direction === 'down') deltaY = pixels;
            else if (direction === 'up') deltaY = -pixels;
            else if (direction === 'right') deltaX = pixels;
            else if (direction === 'left') deltaX = -pixels;
          } else if (scrollBy === 'end') {
            // Scroll to the end in the specified direction
            if (direction === 'down') {
              el.scrollTo({ top: el.scrollHeight, ...scrollOptions });
              return;
            } else if (direction === 'up') {
              el.scrollTo({ top: 0, ...scrollOptions });
              return;
            } else if (direction === 'right') {
              el.scrollTo({ left: el.scrollWidth, ...scrollOptions });
              return;
            } else if (direction === 'left') {
              el.scrollTo({ left: 0, ...scrollOptions });
              return;
            }
          }

          // Perform the scroll
          el.scrollBy({ top: deltaY, left: deltaX, ...scrollOptions });
        }
      }, {
        direction,
        scrollBy,
        amount,
        behavior
      });

    } else {
      // Scroll the page
      console.log('info', 'Scrolling page', {
        direction,
        scrollBy,
        amount
      });

      await ctx.page.evaluate((options) => {
        const { direction, scrollBy, amount, behavior } = options;
        const smooth = behavior === 'smooth';
        const scrollOptions = { behavior: smooth ? 'smooth' : 'instant' };

        if (direction === 'top') {
          window.scrollTo({ top: 0, ...scrollOptions });
        } else if (direction === 'bottom') {
          window.scrollTo({ top: document.body.scrollHeight, ...scrollOptions });
        } else {
          // Calculate scroll amounts
          let deltaX = 0;
          let deltaY = 0;

          if (scrollBy === 'viewport') {
            // Use window dimensions
            if (direction === 'down') deltaY = window.innerHeight;
            else if (direction === 'up') deltaY = -window.innerHeight;
            else if (direction === 'right') deltaX = window.innerWidth;
            else if (direction === 'left') deltaX = -window.innerWidth;
          } else if (scrollBy === 'pixels') {
            const pixels = amount || 300;
            if (direction === 'down') deltaY = pixels;
            else if (direction === 'up') deltaY = -pixels;
            else if (direction === 'right') deltaX = pixels;
            else if (direction === 'left') deltaX = -pixels;
          } else if (scrollBy === 'end') {
            // Scroll to the end in the specified direction
            if (direction === 'down') {
              window.scrollTo({ top: document.body.scrollHeight, ...scrollOptions });
              return;
            } else if (direction === 'up') {
              window.scrollTo({ top: 0, ...scrollOptions });
              return;
            } else if (direction === 'right') {
              window.scrollTo({ left: document.body.scrollWidth, ...scrollOptions });
              return;
            } else if (direction === 'left') {
              window.scrollTo({ left: 0, ...scrollOptions });
              return;
            }
          }

          // Perform the scroll
          window.scrollBy({ top: deltaY, left: deltaX, ...scrollOptions });
        }
      }, {
        direction,
        scrollBy,
        amount,
        behavior
      });
    }

    // Wait after scroll if specified
    if (waitAfter) {
      console.log('debug', `Waiting ${waitAfter}ms after scroll`);
      await ctx.page.waitForTimeout(waitAfter);
    }

    // Get final scroll position
    const scrollPosition = await ctx.page.evaluate((hasContainer, selector) => {
      if (hasContainer && selector) {
        const el = document.querySelector(selector);
        if (el) {
          return {
            scrollTop: el.scrollTop,
            scrollLeft: el.scrollLeft,
            scrollHeight: el.scrollHeight,
            scrollWidth: el.scrollWidth,
            clientHeight: el.clientHeight,
            clientWidth: el.clientWidth
          };
        }
      }
      return {
        scrollTop: window.pageYOffset || document.documentElement.scrollTop,
        scrollLeft: window.pageXOffset || document.documentElement.scrollLeft,
        scrollHeight: document.body.scrollHeight,
        scrollWidth: document.body.scrollWidth,
        clientHeight: window.innerHeight,
        clientWidth: window.innerWidth
      };
    }, !!element, resolvedSelector);

    console.log('info', 'Scroll completed', {
      direction,
      scrollBy,
      amount,
      finalPosition: scrollPosition
    });

    return {
      id: cmd.id,
      actionId: cmd.id,
      status: 'passed',
      scrollPosition,
      elementInfo,
      message: `Scrolled ${direction} ${scrollBy === 'pixels' ? `${amount}px` : scrollBy}`
    };

  } catch (err) {
    console.log('error', 'Error during SCROLL operation', {
      error: err.message,
      selector: cmd.selector,
      direction
    });

    const errorContext = {
      selector: cmd.selector,
      resolvedSelector,
      pageUrl: ctx.page.url(),
      direction,
      scrollBy,
      amount,
      errorType: err.name || 'Unknown',
      suggestion: getScrollErrorSuggestion(err.message)
    };

    return ctx.createErrorResponse(cmd, 'scroll_failed', err.message, errorContext);
  }
}

function getScrollErrorSuggestion(errorMessage) {
  if (errorMessage.includes('timeout')) {
    return 'Scroll operation timed out. The page might still be loading.';
  }
  if (errorMessage.includes('not attached')) {
    return 'Container element was removed from DOM during scroll. Page might have refreshed.';
  }
  if (errorMessage.includes('not scrollable')) {
    return 'Element might not be scrollable. Check if it has overflow:scroll or overflow:auto.';
  }
  return 'Check if the element is scrollable and the scroll parameters are valid.';
}
