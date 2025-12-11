export const command = 'GET_CLICKABLE_ELEMENTS';

export async function handler(cmd, ctx) {
  try {
    ctx.log('info', 'Getting all clickable elements on page');
    console.log('Getting all clickable elements on page');

    // Get all clickable/interactive elements
    const result = await ctx.page.evaluate(() => {
      const allElements = Array.from(document.querySelectorAll('*'));
      const clickableElements = [];

      // Debug counters
      let debugStats = {
        totalElements: allElements.length,
        invisibleElements: 0,
        nonInteractiveElements: 0,
        clickableFound: 0
      };

      // Helper to safely get text content
      const getText = (el) => {
        try {
          return (el.textContent || '').trim();
        } catch (e) {
          return '';
        }
      };

      // Helper to get label text for an element
      const getLabelText = (el) => {
        if (el.id) {
          const label = document.querySelector(`label[for="${el.id}"]`);
          if (label) return getText(label);
        }

        let parent = el.parentElement;
        while (parent) {
          if (parent.tagName === 'LABEL') return getText(parent);
          parent = parent.parentElement;
        }

        return '';
      };

      // Check if element is clickable/interactive
      const isInteractive = (el) => {
        const tag = el.tagName.toLowerCase();

        // Interactive by tag
        if (['a', 'button', 'input', 'select', 'textarea', 'label'].includes(tag)) {
          return true;
        }

        // Interactive by role
        const role = el.getAttribute('role');
        if (['button', 'link', 'checkbox', 'radio', 'tab', 'menuitem'].includes(role)) {
          return true;
        }

        // Interactive by attributes
        if (el.hasAttribute('onclick') ||
            el.hasAttribute('ng-click') ||
            el.hasAttribute('data-action') ||
            el.hasAttribute('href') ||
            (el.hasAttribute('tabindex') && el.getAttribute('tabindex') !== '-1')) {
          return true;
        }

        // Interactive by cursor style
        const style = window.getComputedStyle(el);
        if (style.cursor === 'pointer') {
          return true;
        }

        return false;
      };

      // Process each element
      for (const el of allElements) {
        // Skip invisible elements
        const style = window.getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden' ||
            style.opacity === '0' || el.offsetWidth === 0 || el.offsetHeight === 0) {
          debugStats.invisibleElements++;
          continue;
        }

        // Skip non-interactive elements
        if (!isInteractive(el)) {
          debugStats.nonInteractiveElements++;
          continue;
        }

        // Skip elements that are too small (likely hidden)
        const rect = el.getBoundingClientRect();
        if (rect.width < 5 || rect.height < 5) {
          continue;
        }

        debugStats.clickableFound++;

        // Collect all attributes
        const attributes = {};
        for (const attr of el.attributes) {
          attributes[attr.name] = attr.value;
        }

        // Add special attributes
        attributes['__tagName'] = el.tagName.toLowerCase();
        attributes['__text'] = getText(el).substring(0, 100); // Limit text length

        // Compute element states
        const states = {
          visible: true,
          enabled: !el.disabled,
          editable: ['input', 'textarea'].includes(el.tagName.toLowerCase()) && !el.readOnly,
          checked: el.checked || false,
          selected: el.selected || false
        };
        attributes['__states'] = JSON.stringify(states);

        // Generate primary selector
        let selector = el.tagName.toLowerCase();
        if (el.id) {
          selector = `#${el.id}`;
        } else if (attributes['data-testid']) {
          selector = `[data-testid="${attributes['data-testid']}"]`;
        } else if (el.name) {
          selector = `${el.tagName.toLowerCase()}[name="${el.name}"]`;
        } else if (el.className) {
          // Handle both string className and SVGAnimatedString
          const classNameValue = typeof el.className === 'string'
            ? el.className
            : (el.className.baseVal || '');

          if (classNameValue) {
            const classes = classNameValue.split(' ').filter(c => c.trim() && !c.includes(':'));
            if (classes.length > 0) {
              selector = `${el.tagName.toLowerCase()}.${classes[0]}`;
            }
          }
        }

        // Generate alternative selectors
        const alternativeSelectors = [];
        if (attributes['aria-label']) {
          alternativeSelectors.push(`[aria-label="${attributes['aria-label']}"]`);
        }
        if (el.type && ['input', 'button'].includes(el.tagName.toLowerCase())) {
          alternativeSelectors.push(`${el.tagName.toLowerCase()}[type="${el.type}"]`);
        }

        // Build element info
        const elementInfo = {
          selector,
          alternativeSelectors,
          confidence: 0.9, // High confidence since we're not matching patterns
          description: `${el.tagName.toLowerCase()} element`,
          attributes,
          boundingBox: {
            x: rect.x,
            y: rect.y,
            width: rect.width,
            height: rect.height
          },
          labelText: getLabelText(el) || undefined,
          naturalLanguageDescription: (() => {
            const text = attributes['__text'];
            const label = getLabelText(el);
            const ariaLabel = attributes['aria-label'];
            const placeholder = attributes.placeholder;
            const value = attributes.value;
            const type = attributes.type;
            const tag = el.tagName.toLowerCase();

            // Build description based on available info
            let desc = tag;

            if (type && ['input', 'button'].includes(tag)) {
              desc = `${type} ${tag}`;
            }

            if (ariaLabel) {
              desc += ` labeled "${ariaLabel}"`;
            } else if (label) {
              desc += ` for "${label}"`;
            } else if (placeholder) {
              desc += ` with placeholder "${placeholder}"`;
            } else if (text && text.length > 0) {
              desc += ` with text "${text.substring(0, 30)}${text.length > 30 ? '...' : ''}"`;
            } else if (value && tag === 'button') {
              desc += ` with value "${value}"`;
            }

            return desc;
          })()
        };

        clickableElements.push(elementInfo);
      }

      // Sort by visual prominence (top to bottom, left to right)
      clickableElements.sort((a, b) => {
        const aBox = a.boundingBox;
        const bBox = b.boundingBox;

        // First by approximate row (within 20px is same row)
        const rowDiff = Math.floor(aBox.y / 20) - Math.floor(bBox.y / 20);
        if (rowDiff !== 0) return rowDiff;

        // Then by left position
        return aBox.x - bBox.x;
      });

      // Limit to top 20 most prominent elements
      const topElements = clickableElements.slice(0, 20);

      return {
        elements: topElements,
        debugStats
      };
    });

    const { elements, debugStats } = result;

    ctx.log('info', `Found ${elements.length} clickable elements`);
    console.log(`Found ${elements.length} clickable elements`);

    // Log debug statistics
    ctx.log('info', 'GET_CLICKABLE_ELEMENTS stats:', debugStats);
    console.log('GET_CLICKABLE_ELEMENTS stats:', debugStats);

    // Send clickable elements event
    ctx.wsSend(JSON.stringify({
      event: 'clickable_elements',
      elements: elements,
      timestamp: new Date().toISOString()
    }));

    return {
      id: cmd.id,
      actionId: cmd.id,
      status: 'passed',
      data: {
        found: elements.length,
        clickable_elements: {
          elements: elements,
          stats: debugStats
        }
      }
    };
  } catch (err) {
    ctx.log('error', 'GET_CLICKABLE_ELEMENTS failed', err);
    console.log('GET_CLICKABLE_ELEMENTS failed', err);
    return {
      id: cmd.id,
      actionId: cmd.id,
      status: 'error',
      error: err.message
    };
  }
}
