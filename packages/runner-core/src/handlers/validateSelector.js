export const command = 'VALIDATESELECTOR';

export async function handler(cmd, ctx) {
  const { selector } = cmd;

  if (!selector || typeof selector !== 'string') {
    const error = 'Invalid selector provided';
    ctx.log('error', error);

    // Send error response
    ctx.wsSend(JSON.stringify({
      event: 'selectorValidation',
      actionId: cmd.id,
      exists: false,
      error
    }));

    return {
      id: cmd.id,
      actionId: cmd.id,
      status: 'error',
      error
    };
  }

  try {
    ctx.log('info', `Validating selector: ${selector}`);

    // Set a timeout for the validation
    const VALIDATION_TIMEOUT = 5000; // 5 seconds

    const result = await Promise.race([
      validateSelectorWithMetadata(ctx.page, selector.trim()),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error('Selector validation timeout')), VALIDATION_TIMEOUT)
      )
    ]);

    // Send success response
    ctx.wsSend(JSON.stringify({
      event: 'selectorValidation',
      actionId: cmd.id,
      exists: result.exists,
      metadata: result.metadata
    }));

    ctx.log('info', `Selector validation result: ${result.exists ? 'found' : 'not found'}`);

    return {
      id: cmd.id,
      actionId: cmd.id,
      status: 'passed'
    };

  } catch (error) {
    ctx.log('error', `Selector validation failed: ${error.message}`);

    // Send error response
    ctx.wsSend(JSON.stringify({
      event: 'selectorValidation',
      actionId: cmd.id,
      exists: false,
      error: error.message
    }));

    return {
      id: cmd.id,
      actionId: cmd.id,
      status: 'error',
      error: error.message
    };
  }
}

/**
 * Validates a selector and extracts metadata about the element
 */
async function validateSelectorWithMetadata(page, selector) {
  let element = null;
  let selectorType = 'css';

  try {
    // Determine selector type and find element
    if (selector.startsWith('//') || selector.startsWith('(//')) {
      // XPath selector
      selectorType = 'xpath';
      const elements = await page.$x(selector);
      element = elements.length > 0 ? elements[0] : null;
    } else if (selector.startsWith('text=') || selector.startsWith('role=') ||
               selector.includes('>>') || selector.includes('>>>')) {
      // Playwright-style selector
      selectorType = 'playwright';
      element = await page.$(selector);
    } else {
      // CSS selector (default)
      selectorType = 'css';
      element = await page.$(selector);
    }

    const exists = element !== null;
    let metadata = { selectorType };

    if (exists && element) {
      // Extract comprehensive metadata about the element
      metadata = await element.evaluate((el) => {
        const rect = el.getBoundingClientRect();

        // Get all attributes
        const attributes = {};
        for (let i = 0; i < el.attributes.length; i++) {
          const attr = el.attributes[i];
          attributes[attr.name] = attr.value;
        }

        // Check element state
        const computedStyle = window.getComputedStyle(el);
        const isVisible = rect.width > 0 && rect.height > 0 &&
                         computedStyle.visibility !== 'hidden' &&
                         computedStyle.display !== 'none';

        const isEnabled = !el.disabled &&
                         !el.hasAttribute('disabled') &&
                         computedStyle.pointerEvents !== 'none';

        const isEditable = el.isContentEditable ||
                          ['input', 'textarea', 'select'].includes(el.tagName.toLowerCase()) ||
                          el.hasAttribute('contenteditable');

        return {
          tagName: el.tagName.toLowerCase(),
          text: el.textContent?.trim().slice(0, 200) || '',
          innerText: el.innerText?.trim().slice(0, 200) || '',
          value: el.value || '',
          attributes,
          role: el.getAttribute('role') || '',
          ariaLabel: el.getAttribute('aria-label') || '',
          boundingBox: [
            Math.round(rect.x),
            Math.round(rect.y),
            Math.round(rect.width),
            Math.round(rect.height)
          ],
          states: {
            visible: isVisible,
            enabled: isEnabled,
            editable: isEditable,
            focused: document.activeElement === el,
            checked: el.checked || false,
            selected: el.selected || false
          },
          cssClasses: Array.from(el.classList),
          id: el.id || '',
          name: el.name || '',
          href: el.href || '',
          src: el.src || '',
          alt: el.alt || '',
          title: el.title || ''
        };
      });

      metadata.selectorType = selectorType;
    }

    return { exists, metadata };

  } catch (error) {
    // If there's an error finding the element, it doesn't exist
    return {
      exists: false,
      metadata: {
        selectorType,
        error: error.message
      }
    };
  }
}
