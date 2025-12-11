/**
 * Centralized element selector utilities for Puppeteer
 * Handles various selector types and fallback strategies
 */

/**
 * Parse and find an element using various selector strategies
 * @param {Object} page - Puppeteer page object
 * @param {string} selector - Primary selector
 * @param {Object} cache - Cached element metadata for fallbacks
 * @param {Object} options - Additional options
 * @returns {Object} Result object with element, selector used, and metadata
 */
export async function findElement(page, selector, cache = null, options = {}) {
    const {
      timeout = 3000,
      waitForSelector = false,
      log = () => {} // Default no-op logger
    } = options;

    let element = null;
    let actualSelector = selector;
    let usedFallback = false;
    let selectorType = 'primary';

    try {
      // Try primary selector first
      if (waitForSelector) {
        element = await page.waitForSelector(selector, { timeout }).catch(() => null);
      } else {
        element = await parseAndFindElement(page, selector);
      }

      if (element) {
        log('debug', 'Found element with primary selector', { selector });
      }

      // If element not found and we have cache, try fallback selectors
      if (!element && cache) {
        log('info', 'Primary selector failed, attempting fallback strategies');

        const fallbackResult = await tryFallbackSelectors(page, cache, { log });
        if (fallbackResult.element) {
          element = fallbackResult.element;
          actualSelector = fallbackResult.selector;
          usedFallback = true;
          selectorType = fallbackResult.type;
          log('info', `Fallback successful with ${selectorType} selector: ${actualSelector}`);
        }
      }

      return {
        element,
        selector: actualSelector,
        originalSelector: selector,
        usedFallback,
        selectorType,
        found: !!element
      };

    } catch (error) {
      log('error', 'Error finding element', {
        selector,
        error: error.message,
        stack: error.stack
      });

      return {
        element: null,
        selector,
        originalSelector: selector,
        usedFallback: false,
        selectorType: 'primary',
        found: false,
        error
      };
    }
  }

  /**
   * Parse selector and find element using appropriate method
   * Handles CSS, :has-text(), text=, and other selector formats
   */
  async function parseAndFindElement(page, selector) {
    // Handle :has-text() selector
    if (selector.includes(':has-text(')) {
      const match = selector.match(/^(.+?):has-text\(['"](.+?)['"]\)$/);
      if (match) {
        const [_, baseSelector, textContent] = match;
        const elements = await page.$x(
          `//${baseSelector || '*'}[contains(text(), "${textContent}") or .//*[contains(text(), "${textContent}")]]`
        );
        return elements.length > 0 ? elements[0] : null;
      }
    }

    // Handle text= selector (Playwright style)
    if (selector.startsWith('text=')) {
      const textContent = selector.replace('text=', '').replace(/['"]/g, '');
      const elements = await page.$x(`//*[contains(text(), "${textContent}")]`);
      return elements.length > 0 ? elements[0] : null;
    }

    // Handle :text() selector
    if (selector.includes(':text(')) {
      const match = selector.match(/^(.+?):text\(['"](.+?)['"]\)$/);
      if (match) {
        const [_, baseSelector, textContent] = match;
        const elements = await page.$x(
          `//${baseSelector || '*'}[contains(text(), "${textContent}")]`
        );
        return elements.length > 0 ? elements[0] : null;
      }
    }

    // Handle :text-is() selector (exact match)
    if (selector.includes(':text-is(')) {
      const match = selector.match(/^(.+?):text-is\(['"](.+?)['"]\)$/);
      if (match) {
        const [_, baseSelector, textContent] = match;
        const elements = await page.$x(
          `//${baseSelector || '*'}[text()="${textContent}"]`
        );
        return elements.length > 0 ? elements[0] : null;
      }
    }

    // Default: treat as CSS selector
    return await page.$(selector);
  }

  /**
   * Try various fallback selectors based on cached element metadata
   */
  async function tryFallbackSelectors(page, cache, options = {}) {
    const { log = () => {} } = options;

    // Parse cache if it's a string
    let parsedCache;
    try {
      parsedCache = typeof cache === 'string' ? JSON.parse(cache) : cache;
    } catch (e) {
      log('warn', 'Failed to parse cache data', { error: e.message });
      return { element: null };
    }

    if (!parsedCache) {
      return { element: null };
    }

    // Build prioritized list of fallback selectors
    const fallbackStrategies = [];

    // 1. ID selector (most stable)
    if (parsedCache.attributes?.id) {
      fallbackStrategies.push({
        selector: `#${parsedCache.attributes.id}`,
        type: 'id'
      });
    }

    // 2. Data attributes (very stable)
    if (parsedCache.attributes) {
      Object.entries(parsedCache.attributes).forEach(([key, value]) => {
        if (key.startsWith('data-') && value && typeof value === 'string') {
          fallbackStrategies.push({
            selector: `[${key}="${value}"]`,
            type: 'data-attribute'
          });

          // Combine with text for better specificity
          if (parsedCache.text) {
            fallbackStrategies.push({
              selector: `[${key}="${value}"]:has-text("${parsedCache.text}")`,
              type: 'data-attribute-with-text'
            });
          }
        }
      });

      // data-testid gets special priority
      if (parsedCache.attributes['data-testid']) {
        fallbackStrategies.unshift({
          selector: `[data-testid="${parsedCache.attributes['data-testid']}"]`,
          type: 'data-testid'
        });
      }
    }

    // 3. Text-based selectors (for buttons and links)
    if (parsedCache.text && parsedCache.tagName) {
      const cleanText = parsedCache.text.trim();
      if (cleanText) {
        // Exact text match
        fallbackStrategies.push({
          selector: `${parsedCache.tagName}:text-is("${cleanText}")`,
          type: 'text-exact'
        });

        // Contains text
        fallbackStrategies.push({
          selector: `${parsedCache.tagName}:has-text("${cleanText}")`,
          type: 'text-contains'
        });

        // For buttons with icons/SVGs
        if (parsedCache.tagName.toLowerCase() === 'button') {
          fallbackStrategies.push({
            selector: `button:has(svg):has-text("${cleanText}")`,
            type: 'button-with-icon'
          });
        }
      }
    }

    // 4. ARIA attributes
    if (parsedCache.attributes?.['aria-label']) {
      fallbackStrategies.push({
        selector: `[aria-label="${parsedCache.attributes['aria-label']}"]`,
        type: 'aria-label'
      });
    }

    // 5. Role + text/aria combination
    if (parsedCache.role) {
      if (parsedCache.text) {
        fallbackStrategies.push({
          selector: `[role="${parsedCache.role}"]:has-text("${parsedCache.text}")`,
          type: 'role-with-text'
        });
      }
      if (parsedCache.attributes?.['aria-label']) {
        fallbackStrategies.push({
          selector: `[role="${parsedCache.role}"][aria-label="${parsedCache.attributes['aria-label']}"]`,
          type: 'role-with-aria'
        });
      }
    }

    // 6. Name attribute (for form elements)
    if (parsedCache.attributes?.name) {
      fallbackStrategies.push({
        selector: `[name="${parsedCache.attributes.name}"]`,
        type: 'name-attribute'
      });
    }

    // 7. Placeholder (for inputs)
    if (parsedCache.attributes?.placeholder) {
      fallbackStrategies.push({
        selector: `[placeholder="${parsedCache.attributes.placeholder}"]`,
        type: 'placeholder'
      });
    }

    // 8. Class-based selectors (least stable, but sometimes necessary)
    if (parsedCache.attributes?.class) {
      const classes = parsedCache.attributes.class.split(' ').filter(c => c.trim());
      if (classes.length > 0) {
        // All classes combined
        fallbackStrategies.push({
          selector: `.${classes.join('.')}`,
          type: 'class-combination'
        });

        // Individual significant classes (skip utility classes)
        const significantClasses = classes.filter(c =>
          !c.match(/^(mx?-|my?-|px?-|py?-|text-|bg-|border-|flex|grid|w-|h-)/i)
        );
        significantClasses.forEach(cls => {
          fallbackStrategies.push({
            selector: `.${cls}`,
            type: 'single-class'
          });
        });
      }
    }

    // Try each fallback strategy
    for (const strategy of fallbackStrategies) {
      try {
        log('debug', `Trying fallback: ${strategy.type}`, { selector: strategy.selector });
        const element = await parseAndFindElement(page, strategy.selector);

        if (element) {
          // Verify it's the right element by checking some properties
          const isCorrectElement = await verifyElement(element, parsedCache);
          if (isCorrectElement) {
            return {
              element,
              selector: strategy.selector,
              type: strategy.type
            };
          } else {
            log('debug', 'Element found but verification failed', {
              selector: strategy.selector,
              type: strategy.type
            });
          }
        }
      } catch (e) {
        log('debug', `Fallback failed: ${strategy.type}`, {
          selector: strategy.selector,
          error: e.message
        });
      }
    }

    return { element: null };
  }

  /**
   * Verify that the found element matches expected properties
   */
  async function verifyElement(element, cache) {
    try {
      const elementData = await element.evaluate(el => ({
        tagName: el.tagName,
        id: el.id,
        className: el.className,
        textContent: el.textContent?.trim(),
        type: el.type,
        name: el.name,
        role: el.getAttribute('role'),
        ariaLabel: el.getAttribute('aria-label')
      }));

      // Check tag name matches
      if (cache.tagName && elementData.tagName.toLowerCase() !== cache.tagName.toLowerCase()) {
        return false;
      }

      // If we have text, it should at least be contained in the element
      if (cache.text && elementData.textContent) {
        const cacheText = cache.text.trim().toLowerCase();
        const elementText = elementData.textContent.toLowerCase();
        if (!elementText.includes(cacheText)) {
          return false;
        }
      }

      // Additional checks can be added here
      return true;
    } catch (e) {
      return true; // If we can't verify, assume it's correct
    }
  }

  /**
   * Check element visibility using Puppeteer-compatible methods
   */
  export async function isElementVisible(element) {
    try {
      // Try Puppeteer's isVisible if available
      if (typeof element.isVisible === 'function') {
        return await element.isVisible();
      }

      // Fallback: evaluate visibility manually
      return await element.evaluate(el => {
        if (!el) return false;
        const style = window.getComputedStyle(el);
        const rect = el.getBoundingClientRect();

        return !!(
          rect.width &&
          rect.height &&
          style.visibility !== 'hidden' &&
          style.display !== 'none' &&
          style.opacity !== '0'
        );
      });
    } catch (e) {
      return false;
    }
  }

  /**
   * Check if element is enabled/editable
   */
  export async function isElementEnabled(element) {
    try {
      // Try Puppeteer's isEnabled if available
      if (typeof element.isEnabled === 'function') {
        return await element.isEnabled();
      }

      // Fallback
      return await element.evaluate(el => {
        return !el.disabled && !el.readOnly;
      });
    } catch (e) {
      return true; // Assume enabled if we can't check
    }
  }

  /**
   * Get comprehensive element information for debugging
   */
  export async function getElementInfo(element) {
    try {
      return await element.evaluate(el => ({
        tagName: el.tagName,
        id: el.id,
        className: el.className,
        text: el.textContent?.slice(0, 100),
        type: el.type,
        name: el.name,
        placeholder: el.placeholder,
        disabled: el.disabled,
        readOnly: el.readOnly,
        hidden: el.hidden,
        href: el.href,
        value: el.value,
        checked: el.checked,
        role: el.getAttribute('role'),
        ariaLabel: el.getAttribute('aria-label'),
        dataTestId: el.getAttribute('data-testid'),
        bounds: el.getBoundingClientRect(),
        style: {
          display: window.getComputedStyle(el).display,
          visibility: window.getComputedStyle(el).visibility,
          opacity: window.getComputedStyle(el).opacity
        }
      }));
    } catch (e) {
      return null;
    }
  }
