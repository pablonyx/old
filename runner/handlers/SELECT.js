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

export const command = 'SELECT';

export async function handler(cmd, ctx) {
  // Smart wait before selecting
  await ctx.smartWait({ skipSmartWait: cmd.skipSmartWait });

  // Apply defaults for missing fields
  const selectionMethod = cmd.selectionMethod || 'value';
  const waitForChange = cmd.waitForChange !== false; // Default true

  ctx.log('info', 'Starting SELECT command', {
    selectionMethod,
    optionValue: cmd.optionValue,
    optionText: cmd.optionText,
    optionIndex: cmd.optionIndex,
    selector: cmd.selector,
    waitForChange
  });

  try {
    // Interpolate variables in option values before validation
    let optionValue = cmd.optionValue;
    let optionText = cmd.optionText;

    if (optionValue) {
      try {
        optionValue = ctx.interpolateString(optionValue);
      } catch (err) {
        return ctx.createErrorResponse(cmd, 'option_value_template_error',
          `Failed to process option value template: ${err.message}`);
      }
    }

    if (optionText) {
      try {
        optionText = ctx.interpolateString(optionText);
      } catch (err) {
        return ctx.createErrorResponse(cmd, 'option_text_template_error',
          `Failed to process option text template: ${err.message}`);
      }
    }

    // Validate that at least one selection criteria is provided
    if (selectionMethod === 'value' && !optionValue) {
      return ctx.createErrorResponse(cmd, 'missing_option_value',
        'Selection method is "value" but no optionValue was provided', {
          selectionMethod,
          selector: cmd.selector
        });
    }
    if (selectionMethod === 'text' && !optionText) {
      return ctx.createErrorResponse(cmd, 'missing_option_text',
        'Selection method is "text" but no optionText was provided', {
          selectionMethod,
          selector: cmd.selector
        });
    }
    if (selectionMethod === 'index' && (cmd.optionIndex === null || cmd.optionIndex === undefined)) {
      return ctx.createErrorResponse(cmd, 'missing_option_index',
        'Selection method is "index" but no optionIndex was provided', {
          selectionMethod,
          selector: cmd.selector
        });
    }

    // Interpolate variables in selector
    let resolvedSelector;
    try {
      resolvedSelector = ctx.interpolateString(cmd.selector);
    } catch (err) {
      return ctx.createErrorResponse(cmd, 'selector_template_error',
        `Failed to process selector template: ${err.message}`);
    }

    ctx.log('debug', 'Resolved selector template', {
      original: cmd.selector,
      resolved: resolvedSelector
    });

    // Find the select element
    const result = await findElement(ctx.page, resolvedSelector, cmd.cache, {
      timeout: 5000,
      waitForSelector: false,
      log: ctx.log.bind(ctx)
    });

    if (!result.found) {
      return ctx.createErrorResponse(cmd, 'element_not_found',
        `Select element not found: ${cmd.selector}`, {
          selector: cmd.selector,
          resolvedSelector,
          pageUrl: ctx.page.url()
        });
    }

    const element = result.element;
    const actualSelector = result.actualSelector;
    const usedFallback = result.usedFallback || false;

    // Enrich cache if empty or if we used a fallback
    if (cmd.stepId && (!cmd.cache || Object.keys(cmd.cache).length === 0 || usedFallback)) {
      const enrichedCache = await createCacheFromElement(element, actualSelector);
      if (enrichedCache) {
        sendCacheUpdate(ctx, cmd.stepId, enrichedCache);
      }
    }

    // Check if element is visible
    const isVisible = await isElementVisible(element);
    if (!isVisible) {
      ctx.log('error', 'Select element is not visible', {
        selector: cmd.selector,
        actualSelector,
        pageUrl: ctx.page.url()
      });
      return ctx.createErrorResponse(cmd, 'element_not_visible',
        `Select element is not visible: ${actualSelector}`, {
          selector: cmd.selector,
          actualSelector,
          pageUrl: ctx.page.url(),
          usedFallback
        });
    }

    // Check if element is enabled
    const isEnabled = await isElementEnabled(element);
    if (!isEnabled) {
      ctx.log('error', 'Select element is disabled', {
        selector: cmd.selector,
        actualSelector,
        pageUrl: ctx.page.url()
      });
      return ctx.createErrorResponse(cmd, 'element_disabled',
        `Select element is disabled: ${actualSelector}`, {
          selector: cmd.selector,
          actualSelector,
          pageUrl: ctx.page.url(),
          usedFallback
        });
    }

    // Verify that the element is actually a SELECT element
    const tagName = await element.evaluate(el => el.tagName).catch(() => null);
    if (tagName !== 'SELECT') {
      ctx.log('error', 'Element is not a SELECT element', {
        selector: cmd.selector,
        actualSelector,
        tagName,
        pageUrl: ctx.page.url()
      });
      return ctx.createErrorResponse(cmd, 'not_a_select_element',
        `Element is not a SELECT element (found: ${tagName})`, {
          selector: cmd.selector,
          actualSelector,
          tagName,
          pageUrl: ctx.page.url(),
          suggestion: 'This step only works with native HTML <select> elements. For custom dropdowns, use CLICK steps.',
          usedFallback
        });
    }

    // Get element information for logging
    const elementInfo = await getElementInfo(element);
    if (elementInfo) {
      ctx.log('info', 'Target select element details:', elementInfo);
    }

    // Get current value before selection
    const currentValue = await element.evaluate(el => el.value).catch(() => null);
    ctx.log('debug', 'Current select value', { currentValue });

    // Perform the selection based on the method
    let selectedValue = null;
    let selectedText = null;
    let success = false;

    try {
      switch (selectionMethod) {
        case 'value':
          ctx.log('debug', 'Selecting by value', { optionValue });
          const valueSuccess = await element.evaluate((el, value) => {
            const option = Array.from(el.options).find(opt => opt.value === value);
            if (option) {
              el.value = value;
              // Trigger change event
              el.dispatchEvent(new Event('change', { bubbles: true }));
              el.dispatchEvent(new Event('input', { bubbles: true }));
              return { success: true, text: option.text, value: option.value };
            }
            return { success: false };
          }, optionValue);

          if (!valueSuccess.success) {
            return ctx.createErrorResponse(cmd, 'option_not_found',
              `Option with value "${optionValue}" not found`, {
                selector: cmd.selector,
                actualSelector,
                optionValue,
                availableOptions: await getAvailableOptions(element)
              });
          }
          success = true;
          selectedValue = valueSuccess.value;
          selectedText = valueSuccess.text;
          break;

        case 'text':
          ctx.log('debug', 'Selecting by text', { optionText });
          const textSuccess = await element.evaluate((el, text) => {
            const option = Array.from(el.options).find(opt =>
              opt.text === text || opt.textContent === text || opt.innerText === text
            );
            if (option) {
              el.value = option.value;
              // Trigger change event
              el.dispatchEvent(new Event('change', { bubbles: true }));
              el.dispatchEvent(new Event('input', { bubbles: true }));
              return { success: true, text: option.text, value: option.value };
            }
            return { success: false };
          }, optionText);

          if (!textSuccess.success) {
            return ctx.createErrorResponse(cmd, 'option_not_found',
              `Option with text "${optionText}" not found`, {
                selector: cmd.selector,
                actualSelector,
                optionText,
                availableOptions: await getAvailableOptions(element)
              });
          }
          success = true;
          selectedValue = textSuccess.value;
          selectedText = textSuccess.text;
          break;

        case 'index':
          ctx.log('debug', 'Selecting by index', { optionIndex: cmd.optionIndex });
          const indexSuccess = await element.evaluate((el, index) => {
            if (index < 0 || index >= el.options.length) {
              return { success: false, optionsCount: el.options.length };
            }
            const option = el.options[index];
            el.value = option.value;
            // Trigger change event
            el.dispatchEvent(new Event('change', { bubbles: true }));
            el.dispatchEvent(new Event('input', { bubbles: true }));
            return { success: true, text: option.text, value: option.value };
          }, cmd.optionIndex);

          if (!indexSuccess.success) {
            return ctx.createErrorResponse(cmd, 'index_out_of_bounds',
              `Option index ${cmd.optionIndex} is out of bounds (0-${indexSuccess.optionsCount - 1})`, {
                selector: cmd.selector,
                actualSelector,
                optionIndex: cmd.optionIndex,
                optionsCount: indexSuccess.optionsCount
              });
          }
          success = true;
          selectedValue = indexSuccess.value;
          selectedText = indexSuccess.text;
          break;
      }
    } catch (err) {
      ctx.log('error', 'Error during select operation', {
        error: err.message,
        selectionMethod,
        selector: cmd.selector
      });
      throw err;
    }

    // Wait for any change handlers to complete if requested
    if (waitForChange) {
      ctx.log('debug', 'Waiting for change event handlers to complete');
      await ctx.page.waitForTimeout(100); // Small delay to ensure handlers fire
    }

    // Verify the selection was successful
    const newValue = await element.evaluate(el => el.value).catch(() => null);
    ctx.log('info', 'Selection completed', {
      previousValue: currentValue,
      newValue,
      selectedText,
      selectedValue
    });

    return {
      id: cmd.id,
      actionId: cmd.id,
      status: 'passed',
      message: `Successfully selected option "${selectedText}" (value: ${selectedValue})`,
      context: {
        selector: actualSelector,
        selectionMethod,
        selectedValue,
        selectedText,
        previousValue: currentValue,
        usedFallback
      }
    };

  } catch (err) {
    ctx.log('error', 'Error during SELECT operation', {
      error: err.message,
      selector: cmd.selector,
      selectionMethod
    });

    return ctx.createErrorResponse(cmd, 'select_failed', err.message, {
      selector: cmd.selector,
      pageUrl: ctx.page.url(),
      errorType: err.name || 'Unknown',
      selectionMethod
    });
  }
}

// Helper function to get available options for better error messages
async function getAvailableOptions(element) {
  try {
    return await element.evaluate(el => {
      return Array.from(el.options).map((opt, index) => ({
        index,
        value: opt.value,
        text: opt.text,
        selected: opt.selected
      }));
    });
  } catch (err) {
    return null;
  }
}
