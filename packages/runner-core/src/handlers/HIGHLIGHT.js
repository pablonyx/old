/**
 * HIGHLIGHT – draw an outline around the resolved element
 * Works with Puppeteer and handles various selector types
 *
 * Expected payload from Studio / CLI
 *   { id:"...", type:"highlight", selector:"css=..." }
 */
export const command = 'highlight';

export async function handler(cmd, ctx) {
  const { page } = ctx;
  const sel = cmd.selector;
  if (!sel) {
    return { id: cmd.id, status: 'failed', error: 'selector missing' };
  }

  try {
    let element = null;
    let boundingBox = null;

    // Handle different selector types
    if (sel.includes(':has-text(')) {
      // Extract the base selector and text content
      const match = sel.match(/^(.+?):has-text\(['"](.+?)['"]\)$/);
      if (match) {
        const [_, baseSelector, textContent] = match;

        // Use XPath to find element by text
        const elements = await page.$x(
          `//${baseSelector || '*'}[contains(text(), "${textContent}") or .//*[contains(text(), "${textContent}")]]`
        );

        if (elements.length > 0) {
          element = elements[0];
        }
      }
    } else if (sel.includes('text=')) {
      // Handle Playwright's text= selector
      const textContent = sel.replace('text=', '').replace(/['"]/g, '');
      const elements = await page.$x(`//*[contains(text(), "${textContent}")]`);

      if (elements.length > 0) {
        element = elements[0];
      }
    } else {
      // Regular CSS selector - try Puppeteer's $ method
      element = await page.$(sel);
    }

    // If no element found, return error
    if (!element) {
      return { id: cmd.id, status: 'failed', error: 'Element not found' };
    }

    // Check if element is visible
    const isVisible = await element.evaluate(el => {
      const style = window.getComputedStyle(el);
      return style.display !== 'none' &&
             style.visibility !== 'hidden' &&
             style.opacity !== '0' &&
             el.offsetWidth > 0 &&
             el.offsetHeight > 0;
    });

    if (!isVisible) {
      return { id: cmd.id, status: 'failed', error: 'Element not visible' };
    }

    // Get bounding box
    boundingBox = await element.boundingBox();
    if (!boundingBox) {
      // Fallback: try to get bounds using evaluate
      boundingBox = await element.evaluate(el => {
        const rect = el.getBoundingClientRect();
        return {
          x: rect.left,
          y: rect.top,
          width: rect.width,
          height: rect.height
        };
      });
    }

    if (!boundingBox || boundingBox.width === 0 || boundingBox.height === 0) {
      return { id: cmd.id, status: 'failed', error: 'Could not get element bounds' };
    }

    // Inject the highlight using the bounding box coordinates
    await page.evaluate((bbox) => {
      /* create or reuse overlay */
      let overlay = document.getElementById('__keystone-highlight');
      if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = '__keystone-highlight';
        overlay.style.position = 'fixed';
        overlay.style.pointerEvents = 'none';
        overlay.style.zIndex = '2147483647';
        overlay.style.border = '3px solid #38bdf8'; // cyan-500
        overlay.style.backgroundColor = 'rgba(56, 189, 248, 0.1)'; // subtle fill
        overlay.style.borderRadius = '4px';
        overlay.style.transition = 'all 0.2s ease-in-out';
        document.body.appendChild(overlay);
      }

      // Set position and size
      overlay.style.left   = `${bbox.x}px`;
      overlay.style.top    = `${bbox.y}px`;
      overlay.style.width  = `${bbox.width}px`;
      overlay.style.height = `${bbox.height}px`;
      overlay.style.display = 'block';
      overlay.style.opacity = '1';

      // Add a subtle pulse animation
      overlay.style.animation = 'keystone-pulse 1s ease-in-out';

      // Inject keyframes if not already present
      if (!document.getElementById('__keystone-highlight-styles')) {
        const style = document.createElement('style');
        style.id = '__keystone-highlight-styles';
        style.textContent = `
          @keyframes keystone-pulse {
            0%, 100% { opacity: 1; }
            50% { opacity: 0.7; }
          }
        `;
        document.head.appendChild(style);
      }

      /* auto-remove after 2.5s */
      clearTimeout(window.__keystoneHlT);
      window.__keystoneHlT = setTimeout(() => {
        overlay.style.opacity = '0';
        setTimeout(() => {
          overlay.style.display = 'none';
          overlay.remove();
        }, 200);
      }, 2500);
    }, boundingBox);

    return { id: cmd.id, status: 'passed' };

  } catch (err) {
    console.error('Highlight error:', err);

    // Enhanced fallback for simple selectors
    try {
      const fallbackResult = await page.evaluate((selector) => {
        let el = null;

        // Try different approaches to find the element
        try {
          // First try regular querySelector
          el = document.querySelector(selector);
        } catch (e) {
          // If querySelector fails, try text-based search
          if (selector.includes('has-text')) {
            const match = selector.match(/^(.+?):has-text\(['"](.+?)['"]\)$/);
            if (match) {
              const [_, baseSelector, textContent] = match;
              const candidates = document.querySelectorAll(baseSelector || '*');
              for (const candidate of candidates) {
                if (candidate.textContent && candidate.textContent.includes(textContent)) {
                  el = candidate;
                  break;
                }
              }
            }
          }
        }

        if (!el) {
          throw new Error('Element not found');
        }

        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) {
          throw new Error('Element has no dimensions');
        }

        let overlay = document.getElementById('__keystone-highlight');
        if (!overlay) {
          overlay = document.createElement('div');
          overlay.id = '__keystone-highlight';
          overlay.style.position = 'fixed';
          overlay.style.pointerEvents = 'none';
          overlay.style.zIndex = '2147483647';
          overlay.style.border = '3px solid #38bdf8';
          overlay.style.backgroundColor = 'rgba(56, 189, 248, 0.1)';
          overlay.style.borderRadius = '4px';
          overlay.style.transition = 'all 0.2s ease-in-out';
          document.body.appendChild(overlay);
        }

        overlay.style.left   = `${rect.left}px`;
        overlay.style.top    = `${rect.top}px`;
        overlay.style.width  = `${rect.width}px`;
        overlay.style.height = `${rect.height}px`;
        overlay.style.display = 'block';
        overlay.style.opacity = '1';

        clearTimeout(window.__keystoneHlT);
        window.__keystoneHlT = setTimeout(() => {
          overlay.style.opacity = '0';
          setTimeout(() => {
            overlay.style.display = 'none';
            overlay.remove();
          }, 200);
        }, 2500);

        return { success: true };
      }, sel);

      if (fallbackResult.success) {
        return { id: cmd.id, status: 'passed' };
      }
    } catch (fallbackErr) {
      // Fallback also failed
    }

    return { id: cmd.id, status: 'failed', error: err.message };
  }
}
