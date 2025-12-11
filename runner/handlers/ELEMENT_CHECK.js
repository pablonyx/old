import {
  findElement,
  isElementVisible,
  isElementEnabled,
  getElementInfo
} from './element-selector-utilities.js';

export const command = 'ELEMENT_CHECK';

function status(passed) {
  return passed ? 'passed' : 'failed';
}

export async function handler(cmd, ctx) {
  // Smart wait before checking element
  await ctx.smartWait({ skipSmartWait: cmd.skipSmartWait });

  /* ---------- 1. validate upfront ---------- */
  const { assertionType } = cmd;
  const bad = (msg, context = {}) =>
    ctx.createErrorResponse(cmd, 'invalid_assertion_config', msg, context);

  if (!assertionType)
    return bad('assertionType is required', {
      availableTypes: ['EXISTS', 'ELEMENT_TEXT', 'ELEMENT_ATTRIBUTE', 'ELEMENT_STATE']
    });

  if (assertionType === 'ELEMENT_ATTRIBUTE' && !cmd.attributeName)
    return bad('attributeName must be provided for ELEMENT_ATTRIBUTE', {
      assertionType,
      suggestion: 'Specify which attribute to check (e.g., "value", "href", "class")'
    });

  if (assertionType === 'ELEMENT_TEXT' && !cmd.expectedValue)
    return bad('expectedValue must be provided for ELEMENT_TEXT', {
      assertionType,
      suggestion: 'Specify the expected text content'
    });

  if (assertionType === 'ELEMENT_STATE' && !cmd.elementState)
    return bad('elementState must be provided for ELEMENT_STATE', {
      assertionType,
      availableStates: ['visible', 'hidden', 'enabled', 'disabled', 'checked', 'unchecked', 'editable'],
      suggestion: 'Specify which state to check'
    });

  /* ---------- 2. locate element ---------- */
  let selector = cmd.selector.replace(/\{\{(\w+)\}\}/g, (_, k) => ctx.vars[k] ?? '');

  ctx.log('info', `Checking element assertion: ${assertionType}`, {
    selector,
    expected: cmd.expectedValue || cmd.elementState || cmd.attributeName
  });

  // Use centralized element finding logic with waitForSelector
  const result = await findElement(ctx.page, selector, cmd.cache, {
    timeout: 3000,
    waitForSelector: true,
    log: ctx.log
  });

  if (!result.found) {
    return ctx.createFailureResponse(cmd, 'element to exist', 'element not found', {
      selector: cmd.selector,
      actualSelector: selector,
      assertionType,
      pageUrl: ctx.page.url(),
      suggestion: 'Check if the selector is correct and the element exists on the page',
      triedFallback: !!cmd.cache,
      fallbackAttempted: result.usedFallback
    });
  }

  const { element: handle, selector: actualSelector, usedFallback, selectorType } = result;

  /* ---------- 3. assertion execution ---------- */
  let passed = false, actual, expected;

  try {
    if (assertionType === 'EXISTS') {
      passed = true; // we already found the element
      actual = 'element exists';
      expected = 'element to exist';

    } else if (assertionType === 'ELEMENT_TEXT') {
      const text = await handle.textContent();
      actual = text || '';
      expected = cmd.expectedValue;
      passed = actual.includes(expected);

    } else if (assertionType === 'ELEMENT_ATTRIBUTE') {
      const attrValue = await handle.getAttribute(cmd.attributeName);
      actual = attrValue || '';
      expected = cmd.expectedValue;
      passed = actual === expected;

      // If attribute doesn't exist, get available attributes for better error message
      if (attrValue === null && !passed) {
        const availableAttributes = await handle.evaluate(el => {
          const attrs = [];
          for (let attr of el.attributes) {
            attrs.push(attr.name);
          }
          return attrs;
        });

        // Store available attributes for error context
        handle._availableAttributes = availableAttributes;
      }

    } else if (assertionType === 'ELEMENT_STATE') {
      const state = cmd.elementState;

      switch (state) {
        case 'visible':
          actual = await isElementVisible(handle);
          expected = true;
          break;
        case 'hidden':
          actual = !(await isElementVisible(handle));
          expected = true;
          break;
        case 'enabled':
          actual = await isElementEnabled(handle);
          expected = true;
          break;
        case 'disabled':
          actual = !(await isElementEnabled(handle));
          expected = true;
          break;
        case 'checked':
          actual = await handle.evaluate(el => el.checked).catch(() => false);
          expected = true;
          break;
        case 'unchecked':
          actual = !(await handle.evaluate(el => el.checked).catch(() => false));
          expected = true;
          break;
        case 'editable':
          actual = await handle.evaluate(el => {
            // Check if element is editable - not readonly, not disabled, and is an input/textarea
            const isInputOrTextarea = ['INPUT', 'TEXTAREA'].includes(el.tagName);
            const isContentEditable = el.contentEditable === 'true';
            const isNotReadonly = !el.readOnly;
            const isNotDisabled = !el.disabled;
            return (isInputOrTextarea || isContentEditable) && isNotReadonly && isNotDisabled;
          });
          expected = true;
          break;
        default:
          return ctx.createErrorResponse(cmd, 'invalid_element_state',
            `Unknown element state: ${state}`, {
              state,
              availableStates: ['visible', 'hidden', 'enabled', 'disabled', 'checked', 'unchecked', 'editable']
            });
      }

      passed = actual === expected;
    }

    // Get additional element context for better error reporting using centralized utility
    const elementInfo = await getElementInfo(handle);

    const resultObj = {
      id: cmd.id,
      actionId: cmd.id,
      status: status(passed),
      assertionResult: {
        type: assertionType,
        passed,
        expected,
        actual,
        selector: actualSelector,
        elementInfo,
        usedFallback,
        selectorType,
        actualSelector
      }
    };

    if (passed) {
      ctx.log('info', `Element assertion passed: ${assertionType}${usedFallback ? ` (using ${selectorType} fallback)` : ''}`, {
        selector: actualSelector,
        expected,
        actual
      });
    } else {
      ctx.log('warn', `Element assertion failed: ${assertionType}${usedFallback ? ` (using ${selectorType} fallback)` : ''}`, {
        selector: actualSelector,
        expected,
        actual,
        elementInfo
      });

      resultObj.error = `Assertion failed: expected ${expected}, got ${actual}`;
      resultObj.errorDetails = {
        type: 'assertion_failure',
        assertionType,
        expected,
        actual,
        selector: actualSelector,
        elementInfo,
        usedFallback,
        selectorType,
        availableAttributes: handle._availableAttributes,
        suggestion: getAssertionFailureSuggestion(assertionType, expected, actual, handle._availableAttributes)
      };
    }

    return resultObj;

  } catch (err) {
    const elementInfo = handle ? await getElementInfo(handle).catch(() => null) : null;

    const errorContext = {
      selector: cmd.selector,
      actualSelector,
      assertionType,
      pageUrl: ctx.page.url(),
      errorType: err.name || 'Unknown',
      suggestion: 'Check if the element exists and the assertion parameters are correct',
      usedFallback,
      selectorType,
      triedFallback: !!cmd.cache,
      elementInfo
    };

    ctx.log('error', 'Element assertion error', {
      selector: cmd.selector,
      actualSelector,
      assertionType,
      error: err.message,
      stack: err.stack,
      usedFallback
    });

    return ctx.createErrorResponse(cmd, 'assertion_error', err.message, errorContext);
  }
}

function getAssertionFailureSuggestion(assertionType, expected, actual, availableAttributes) {
  switch (assertionType) {
    case 'ELEMENT_TEXT':
      if (typeof actual === 'string' && actual.length === 0) {
        return 'Element has no text content. Check if the element contains the expected text.';
      }
      return `Expected text "${expected}" but found "${actual}". Check if the text content matches exactly.`;

    case 'ELEMENT_ATTRIBUTE':
      if (!actual) {
        const attrSuggestion = availableAttributes && availableAttributes.length > 0
          ? ` Available attributes on this element: ${availableAttributes.join(', ')}`
          : '';
        return `Attribute does not exist or is empty. Check if the attribute is present on the element.${attrSuggestion}`;
      }
      return `Expected attribute value "${expected}" but found "${actual}". Check if the attribute value matches exactly.`;

    case 'ELEMENT_STATE':
      return `Element is not in the expected state "${expected}". Check if there are conditions affecting the element's state (CSS, JavaScript, form validation, etc.).`;

    default:
      return 'Check if the assertion parameters are correct and the element is in the expected state.';
  }
}
