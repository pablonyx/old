// validate-selector-handler.js
import { findElement }       from './element-selector-utilities.js';

// same helper as CLICK
// import type { Page }         from 'puppeteer-core';
const resolve = (text, vars) => text.replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k] || '');
export const command = 'VALIDATE_SELECTOR';

/**
 * Generate alternative selectors from element attributes
 */
function generateAlternativeSelectors(metadata) {
  const selectors = [];
  const { attributes = {}, tagName, text } = metadata;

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
  if (text && ['button', 'a'].includes(tagName.toLowerCase())) {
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
}

export async function handler(cmd, ctx) {
  const resolvedSelector = resolve(cmd.selector, ctx.vars);

  try {
    ctx.log('info', `VALIDATE_SELECTOR: ${resolvedSelector}`);

    /* ---------------------------------------------------------- *
     * 1. Try to locate the element via your shared engine
     * ---------------------------------------------------------- */
    const result = await findElement(
      ctx.page,
      resolvedSelector,
      cmd.cache,               // previous metadata, optional
      { timeout: 5_000, waitForSelector: false, log: ctx.log },
    );

    if (!result.found) {
      ctx.log('info', 'VALIDATE_SELECTOR: not found');
      return {
        id:        cmd.id,
        actionId:  cmd.id,
        status:    'passed',
        event:     'selectorValidation',
        selector:  cmd.selector,
        exists:    false,
        metadata:  null,
      };
    }

    const { element, selector: actualSelector, usedFallback, selectorType } = result;

    /* ---------------------------------------------------------- *
     * 2. Extract rich metadata for caching / fallbacks
     * ---------------------------------------------------------- */
    const metadata = await element.evaluate(el => {
      const rect = el.getBoundingClientRect();
      return {
        tagName: el.tagName.toLowerCase(),
        text:    (el.textContent || '').trim(),
        bounds:  [rect.left, rect.top, rect.width, rect.height],

        // attributes
        attributes: Object.fromEntries([...el.attributes].map(a => [a.name, a.value])),

        // quick access for common props
        id:          el.id,
        class:       el.className,
        role:        el.getAttribute('role'),
        href:        el.getAttribute('href'),
        name:        el.getAttribute('name'),
        type:        el.type,
        placeholder: el.placeholder,
        value:       el.value,
        ariaLabel:   el.getAttribute('aria-label'),

        // helpful flags
        visible: rect.width > 0 && rect.height > 0 &&
                 getComputedStyle(el).visibility !== 'hidden' &&
                 getComputedStyle(el).display    !== 'none'   &&
                 getComputedStyle(el).opacity    !== '0',
        enabled: !(el).disabled && !(el).readOnly,
      };
    });

    // Generate alternative selectors for fallback
    const alternativeSelectors = generateAlternativeSelectors(metadata);
    metadata.alternativeSelectors = alternativeSelectors;

    ctx.log(
      'info',
      `VALIDATE_SELECTOR: success via ${usedFallback ? 'fallback' : 'primary'} selector`,
      { actualSelector, selectorType, tagName: metadata.tagName, text: metadata.text.slice(0, 30) },
    );

    return {
      id:          cmd.id,
      actionId:    cmd.id,
      status:      'passed',
      event:       'selectorValidation',
      selector:    cmd.selector,
      exists:      true,
      metadata,                 // <-- cache this in your DB/test-step
      usedFallback,
      selectorType,
      actualSelector,           // useful for debugging
    };

  } catch (err) {
    ctx.log('error', `VALIDATE_SELECTOR error: ${err.message}`, { selector: cmd.selector });
    return {
      id:        cmd.id,
      actionId:  cmd.id,
      status:    'error',
      event:     'selectorValidation',
      selector:  cmd.selector,
      exists:    false,
      error:     err.message,
    };
  }
}
