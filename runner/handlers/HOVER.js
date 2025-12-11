import {
  findElement,
  isElementVisible,
  getElementInfo
} from './element-selector-utilities.js';

export const command = 'HOVER';

function resolve(text, vars) {
  if (!text) return text;
  return text.replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k] || '');
}

export async function handler(cmd, ctx) {
  // Apply defaults for missing fields and convert to numbers
  const duration = parseInt(cmd.duration) || 0;
  const offsetX = parseInt(cmd.offsetX) || 0;
  const offsetY = parseInt(cmd.offsetY) || 0;
  const position = cmd.position || 'center';

  console.log('info', 'Starting HOVER command', {
    selector: cmd.selector,
    duration,
    offsetX,
    offsetY,
    position
  });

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
          resolvedSelector,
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

    // Get element information for logging
    console.log('debug', 'Getting element info');
    const elementInfo = await getElementInfo(element);
    console.log('debug', 'Element details', elementInfo);

    // Get element bounding box
    const box = await element.boundingBox();
    if (!box) {
      console.log('warn', 'Could not get element bounding box');
      return ctx.createErrorResponse(cmd, 'hover_failed',
        'Could not get element position for hover', {
          selector: cmd.selector,
          actualSelector,
          pageUrl: ctx.page.url()
        });
    }

    console.log('debug', 'Element bounding box', {
      x: box.x,
      y: box.y,
      width: box.width,
      height: box.height
    });

    // Calculate hover position based on position parameter
    let x, y;
    switch (position) {
      case 'topLeft':
        x = box.x + offsetX;
        y = box.y + offsetY;
        break;
      case 'topRight':
        x = box.x + box.width + offsetX;
        y = box.y + offsetY;
        break;
      case 'bottomLeft':
        x = box.x + offsetX;
        y = box.y + box.height + offsetY;
        break;
      case 'bottomRight':
        x = box.x + box.width + offsetX;
        y = box.y + box.height + offsetY;
        break;
      case 'center':
      default:
        x = box.x + box.width / 2 + offsetX;
        y = box.y + box.height / 2 + offsetY;
        break;
    }

    console.log('debug', 'Hover calculation details', {
      boxX: box.x,
      boxWidth: box.width,
      offsetX: offsetX,
      calculatedX: x,
      formula: `${box.x} + ${box.width}/2 + ${offsetX} = ${x}`
    });

    console.log('info', 'Performing hover', {
      selector: actualSelector,
      position,
      x,
      y,
      duration
    });

    // Inject the hover dot indicator
    try {
      await ctx.page.evaluate(({ x, y, duration }) => {
        console.log('Creating hover dot at:', { x, y });

        // Create or reuse hover dot
        let dot = document.getElementById('__keystone-hover-dot');
        if (!dot) {
          dot = document.createElement('div');
          dot.id = '__keystone-hover-dot';
          dot.style.position = 'fixed';
          dot.style.pointerEvents = 'none';
          dot.style.zIndex = '2147483647';
          dot.style.width = '12px';
          dot.style.height = '12px';
          dot.style.borderRadius = '50%';
          dot.style.backgroundColor = '#ef4444'; // red-500
          dot.style.border = '2px solid #ffffff';
          dot.style.boxShadow = '0 0 0 1px rgba(0,0,0,0.3), 0 2px 4px rgba(0,0,0,0.2)';
          dot.style.transition = 'opacity 0.2s ease-in-out';
          document.body.appendChild(dot);
        }

      // Inject keyframes if not already present
      if (!document.getElementById('__keystone-hover-styles')) {
        const style = document.createElement('style');
        style.id = '__keystone-hover-styles';
        style.textContent = `
          @keyframes keystone-hover-pulse {
            0%, 100% {
              transform: translate(-50%, -50%) scale(1);
              opacity: 0.9;
            }
            50% {
              transform: translate(-50%, -50%) scale(1.2);
              opacity: 0.7;
            }
          }
        `;
        document.head.appendChild(style);
      }

      // Get viewport dimensions and scroll position
      const viewport = {
        width: window.innerWidth,
        height: window.innerHeight,
        scrollX: window.pageXOffset || document.documentElement.scrollLeft,
        scrollY: window.pageYOffset || document.documentElement.scrollTop
      };

      // Convert page coordinates to viewport coordinates
      const viewportX = x - viewport.scrollX;
      const viewportY = y - viewport.scrollY;

      // Ensure dot stays within viewport bounds
      const clampedX = Math.max(6, Math.min(viewportX, viewport.width - 6));
      const clampedY = Math.max(6, Math.min(viewportY, viewport.height - 6));

      console.log('Hover dot positioning:', {
        pageCoords: { x, y },
        viewportCoords: { x: viewportX, y: viewportY },
        clampedCoords: { x: clampedX, y: clampedY },
        viewport
      });

      // Position the dot (centered on the hover point)
      dot.style.left = `${clampedX}px`;
      dot.style.top = `${clampedY}px`;
      dot.style.transform = 'translate(-50%, -50%)';
      dot.style.display = 'block';
      dot.style.opacity = '0.9';
      dot.style.animation = 'keystone-hover-pulse 0.8s ease-in-out infinite';

      // Clear any existing timeout
      clearTimeout(window.__keystoneHoverDotTimeout);

      // Set timeout to hide the dot after hover duration + 500ms
      const hideDelay = duration > 0 ? duration + 500 : 1000;
      window.__keystoneHoverDotTimeout = setTimeout(() => {
        dot.style.opacity = '0';
        dot.style.animation = 'none';
        setTimeout(() => {
          dot.style.display = 'none';
        }, 200);
      }, hideDelay);

      return { success: true, position: { x, y } };
    }, { x, y, duration });
    } catch (err) {
      console.log('warn', 'Failed to inject hover dot indicator', { error: err.message });
      // Continue with hover even if indicator fails
    }

    // Move mouse to the calculated position
    await ctx.page.mouse.move(x, y);

    // If duration is specified, keep hovering for that duration
    if (duration > 0) {
      console.log('debug', `Hovering for ${duration}ms`);
      await new Promise(resolve => setTimeout(resolve, duration));
    }

    console.log('info',
      `Successfully hovered over element: ${actualSelector}${usedFallback ? ` (using ${selectorType} fallback)` : ''}`,
      {
        ...elementInfo,
        hoverPosition: { x, y },
        position,
        duration
      }
    );

    return {
      id: cmd.id,
      actionId: cmd.id,
      status: 'passed',
      message: `Hovered over element at position ${position}`,
      elementInfo,
      usedFallback,
      selectorType,
      actualSelector,
      hoverPosition: { x, y }
    };

  } catch (err) {
    console.log('error', 'Error during HOVER operation', {
      error: err.message,
      selector: cmd.selector
    });

    const errorContext = {
      selector: cmd.selector,
      resolvedSelector,
      pageUrl: ctx.page.url(),
      errorType: err.name || 'Unknown',
      position,
      duration,
      offsetX,
      offsetY
    };

    console.log('error', 'HOVER failed', {
      selector: cmd.selector,
      error: err.message,
      stack: err.stack
    });

    return ctx.createErrorResponse(cmd, 'hover_failed', err.message, errorContext);
  }
}
