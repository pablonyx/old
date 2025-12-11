/**
 * Cache utilities for element metadata enrichment
 */

/**
 * Send cache update to frontend via WebSocket
 */
export function sendCacheUpdate(ctx, stepId, cache) {
  if (!ctx.ws || !stepId) return;

  try {
    ctx.ws.send(JSON.stringify({
      event: 'cacheUpdate',
      stepId: stepId,
      cache: cache
    }));

    ctx.log('debug', `Cache update sent for step ${stepId}`);
  } catch (error) {
    ctx.log('error', `Failed to send cache update: ${error.message}`);
  }
}

/**
 * Generate alternative selectors from element
 */
export async function generateAlternativeSelectorsFromElement(element) {
  try {
    const attributes = await element.evaluate(el => {
      const attrs = {};
      for (const attr of el.attributes) {
        attrs[attr.name] = attr.value;
      }
      return attrs;
    });

    const tagName = await element.evaluate(el => el.tagName.toLowerCase());
    const text = await element.evaluate(el => (el.textContent || '').trim().substring(0, 100));

    const selectors = [];

    // ID selector (most stable)
    if (attributes.id) {
      selectors.push(`#${attributes.id}`);
    }

    // data-testid (very stable)
    if (attributes['data-testid']) {
      selectors.push(`[data-testid="${attributes['data-testid']}"]`);
    }

    // Other data attributes
    Object.keys(attributes).forEach(key => {
      if (key.startsWith('data-') && key !== 'data-testid' && attributes[key]) {
        selectors.push(`[${key}="${attributes[key]}"]`);
      }
    });

    // Aria label
    if (attributes['aria-label']) {
      selectors.push(`[aria-label="${attributes['aria-label']}"]`);
    }

    // Text content (for buttons/links)
    if (text && ['button', 'a'].includes(tagName)) {
      selectors.push(`:text-is("${text}")`);
      selectors.push(`:has-text("${text}")`);
    }

    // Role + text combination
    if (attributes.role && text) {
      selectors.push(`[role="${attributes.role}"]:has-text("${text}")`);
    }

    // Name attribute (for inputs)
    if (attributes.name) {
      selectors.push(`[name="${attributes.name}"]`);
    }

    // Type + name combination for inputs
    if (attributes.type && attributes.name) {
      selectors.push(`input[type="${attributes.type}"][name="${attributes.name}"]`);
    }

    // Placeholder (for inputs)
    if (attributes.placeholder) {
      selectors.push(`[placeholder="${attributes.placeholder}"]`);
    }

    return selectors;
  } catch (error) {
    return [];
  }
}

/**
 * Create cache data from element
 */
export async function createCacheFromElement(element, selector) {
  try {
    const elementInfo = await element.evaluate(el => {
      const rect = el.getBoundingClientRect();
      const attrs = {};
      for (const attr of el.attributes) {
        attrs[attr.name] = attr.value;
      }

      return {
        tagName: el.tagName.toLowerCase(),
        text: (el.textContent || '').trim().substring(0, 100),
        attributes: attrs,
        boundingBox: [rect.left, rect.top, rect.width, rect.height],
        visible: rect.width > 0 && rect.height > 0 &&
                getComputedStyle(el).visibility !== 'hidden' &&
                getComputedStyle(el).display !== 'none',
        enabled: !(el).disabled && !(el).readOnly
      };
    });

    const alternativeSelectors = await generateAlternativeSelectorsFromElement(element);

    return {
      selector: selector,
      alternativeSelectors: alternativeSelectors,
      tagName: elementInfo.tagName,
      text: elementInfo.text,
      attributes: elementInfo.attributes,
      boundingBox: elementInfo.boundingBox,
      visible: elementInfo.visible,
      enabled: elementInfo.enabled
    };
  } catch (error) {
    return null;
  }
}
