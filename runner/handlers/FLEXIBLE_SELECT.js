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

export const command = 'FLEXIBLE_SELECT';

export async function handler(cmd, ctx) {
  console.log('info', 'Starting FLEXIBLE_SELECT command', {
    selector: cmd.selector,
    optionSelector: cmd.optionSelector,
    selectionMethod: cmd.selectionMethod
  });

  // Smart wait before interaction
  await ctx.smartWait({ skipSmartWait: cmd.skipSmartWait });

  // Resolve variables in selectors
  const resolvedSelector = ctx.interpolateString(cmd.selector);
  const resolvedOptionSelector = ctx.interpolateString(cmd.optionSelector);

  try {
    // Step 1: Find the dropdown trigger element
    console.log('debug', 'Finding dropdown trigger', { selector: resolvedSelector });
    const triggerResult = await findElement(ctx.page, resolvedSelector, cmd.cache, {
      timeout: 5000,
      waitForSelector: false,
      log: console.log
    });

    if (!triggerResult.found) {
      console.log('warn', 'Dropdown trigger not found', { selector: cmd.selector });
      return ctx.createErrorResponse(cmd, 'trigger_not_found',
        `Dropdown trigger not found: ${cmd.selector}`, {
          selector: cmd.selector,
          resolvedSelector: resolvedSelector,
          pageUrl: ctx.page.url(),
          suggestion: 'Check if the dropdown trigger selector is correct'
        });
    }

    const { element: triggerElement, selector: actualSelector, usedFallback } = triggerResult;

    // Enrich cache if needed
    if (cmd.stepId && (!cmd.cache || Object.keys(cmd.cache).length === 0 || usedFallback)) {
      const enrichedCache = await createCacheFromElement(triggerElement, actualSelector);
      if (enrichedCache) {
        sendCacheUpdate(ctx, cmd.stepId, enrichedCache);
      }
    }

    // Check if element is visible and enabled
    const isVisible = await isElementVisible(triggerElement);
    if (!isVisible) {
      return ctx.createErrorResponse(cmd, 'element_not_visible',
        `Dropdown trigger is not visible: ${actualSelector}`, {
          selector: cmd.selector,
          actualSelector,
          pageUrl: ctx.page.url()
        });
    }

    const isEnabled = await isElementEnabled(triggerElement);
    if (!isEnabled) {
      return ctx.createErrorResponse(cmd, 'element_disabled',
        `Dropdown trigger is disabled: ${actualSelector}`, {
          selector: cmd.selector,
          actualSelector,
          pageUrl: ctx.page.url()
        });
    }

    // Step 2: Check if it's a native SELECT element
    const tagName = await triggerElement.evaluate(el => el.tagName);
    console.log('debug', 'Element tag name', { tagName });

    if (tagName === 'SELECT') {
      // Delegate to native select handling
      console.log('info', 'Detected native SELECT element, using native handling');
      return await handleNativeSelect(triggerElement, cmd, ctx, resolvedOptionSelector);
    }

    // Step 3: Handle custom dropdown
    console.log('info', 'Detected custom dropdown, using multi-click approach');

    // Check if dropdown is already open
    const wasExpanded = await triggerElement.evaluate(el =>
      el.getAttribute('aria-expanded') === 'true' ||
      el.getAttribute('data-state') === 'open'
    );
    console.log('debug', 'Dropdown state before click', { wasExpanded });

    if (!wasExpanded) {
      // Click to open dropdown
      console.log('debug', 'Clicking to open dropdown');
      await triggerElement.click();

      // Wait for dropdown animation
      await ctx.page.waitForTimeout(300);
    }

    // Step 4: Find options container
    let optionsContainer = null;

    if (cmd.optionContainerSelector) {
      // User provided specific container selector
      console.log('debug', 'Using provided options container selector', { selector: cmd.optionContainerSelector });
      try {
        optionsContainer = await ctx.page.waitForSelector(cmd.optionContainerSelector, {
          timeout: 5000,
          state: 'visible'
        });
      } catch (e) {
        console.log('warn', 'Provided options container not found', { selector: cmd.optionContainerSelector });
      }
    }

    if (!optionsContainer) {
      // Auto-detect container
      console.log('debug', 'Auto-detecting options container');
      const containerSelectors = [
        // Common patterns for dropdown containers
        '[role="listbox"]:visible',
        '[role="menu"]:visible',
        '[data-radix-popper-content-wrapper]',
        '[data-radix-menu-content]',
        '[data-radix-select-content]',
        '[data-reach-listbox-options]',
        '.MuiMenu-paper',
        '.ant-select-dropdown',
        '.dropdown-menu:visible',
        '[aria-label*="options"]:visible',
        // Check relative to trigger
        `${actualSelector} + [role="listbox"]`,
        `${actualSelector} ~ [role="listbox"]`
      ];

      for (const selector of containerSelectors) {
        try {
          const elements = await ctx.page.$$(selector);
          for (const element of elements) {
            const isVis = await element.isVisible().catch(() => false);
            if (isVis) {
              optionsContainer = element;
              console.log('debug', 'Found options container', { selector });
              break;
            }
          }
          if (optionsContainer) break;
        } catch (e) {
          continue;
        }
      }
    }

    // If still not found, try AI-based detection
    if (!optionsContainer && ctx.backend && ctx.backend.aiLocate) {
      console.log('debug', 'Using AI to locate options container');
      try {
        const aiResult = await ctx.backend.aiLocate({
          html: await ctx.page.content(),
          screenshot: await ctx.page.screenshot({ encoding: 'base64' }),
          hint: {
            kind: 'description',
            text: `dropdown options menu that appeared after clicking ${actualSelector}. Looking for options list or menu items.`
          },
          actionContext: { stepType: 'FLEXIBLE_SELECT' }
        });

        if (aiResult.primarySelector) {
          optionsContainer = await ctx.page.$(aiResult.primarySelector);
          console.log('debug', 'AI found options container', { selector: aiResult.primarySelector });
        }
      } catch (e) {
        console.log('warn', 'AI detection failed', { error: e.message });
      }
    }

    // Last resort: find any visible element with role="option"
    if (!optionsContainer) {
      console.log('debug', 'Last resort: looking for any visible options');
      const options = await ctx.page.$$('[role="option"]:visible');
      if (options.length > 0) {
        // Create a virtual container (the page itself)
        optionsContainer = ctx.page;
        console.log('debug', 'Using page as container, found visible options', { count: options.length });
      }
    }

    if (!optionsContainer) {
      return ctx.createErrorResponse(cmd, 'options_not_found',
        'Dropdown options container not found after opening dropdown', {
          selector: cmd.selector,
          actualSelector,
          pageUrl: ctx.page.url(),
          suggestion: 'The dropdown may not have opened properly, or options are rendered in an unexpected way'
        });
    }

    // Step 5: Find and click the specific option
    console.log('debug', 'Looking for option', {
      optionSelector: resolvedOptionSelector,
      method: cmd.selectionMethod || 'auto'
    });

    let optionElement = null;
    const selectionMethod = cmd.selectionMethod || 'auto';

    switch (selectionMethod) {
      case 'auto':
        // Try multiple methods
        optionElement = await findOptionByText(optionsContainer, resolvedOptionSelector);
        if (!optionElement) {
          optionElement = await findOptionByValue(optionsContainer, resolvedOptionSelector);
        }
        if (!optionElement) {
          optionElement = await findOptionBySelector(optionsContainer, resolvedOptionSelector);
        }
        break;

      case 'text':
        optionElement = await findOptionByText(optionsContainer, resolvedOptionSelector);
        break;

      case 'value':
        optionElement = await findOptionByValue(optionsContainer, resolvedOptionSelector);
        break;

      case 'contains':
        optionElement = await findOptionByContains(optionsContainer, resolvedOptionSelector);
        break;

      case 'selector':
        optionElement = await findOptionBySelector(optionsContainer, resolvedOptionSelector);
        break;
    }

    if (!optionElement) {
      // Get available options for error message
      const availableOptions = await getAvailableOptions(optionsContainer);

      return ctx.createErrorResponse(cmd, 'option_not_found',
        `Option "${resolvedOptionSelector}" not found in dropdown`, {
          selector: cmd.selector,
          optionSelector: cmd.optionSelector,
          resolvedOptionSelector,
          selectionMethod,
          availableOptions: availableOptions.slice(0, 10),
          totalOptions: availableOptions.length,
          suggestion: availableOptions.length > 0
            ? `Available options: ${availableOptions.slice(0, 5).join(', ')}${availableOptions.length > 5 ? '...' : ''}`
            : 'No options found in the dropdown'
        });
    }

    // Click the option
    console.log('info', 'Clicking option');
    await optionElement.click();

    // Verify dropdown closed if requested
    if (cmd.verifyClose !== false && !wasExpanded) {
      await ctx.page.waitForTimeout(100);
      const isClosed = await triggerElement.evaluate(el =>
        el.getAttribute('aria-expanded') !== 'true' &&
        el.getAttribute('data-state') !== 'open'
      ).catch(() => true);

      if (!isClosed) {
        console.log('debug', 'Dropdown still open, pressing Escape');
        await ctx.page.keyboard.press('Escape');
      }
    }

    console.log('info', 'Successfully selected option from dropdown', {
      trigger: actualSelector,
      option: resolvedOptionSelector,
      dropdownType: 'custom'
    });

    return {
      id: cmd.id,
      actionId: cmd.id,
      status: 'passed',
      selectedOption: resolvedOptionSelector,
      dropdownType: 'custom',
      usedFallback
    };

  } catch (err) {
    console.log('error', 'Error during FLEXIBLE_SELECT operation', {
      error: err.message,
      selector: cmd.selector,
      optionSelector: cmd.optionSelector
    });

    return ctx.createErrorResponse(cmd, 'flexible_select_failed', err.message, {
      selector: cmd.selector,
      optionSelector: cmd.optionSelector,
      resolvedSelector,
      resolvedOptionSelector,
      pageUrl: ctx.page.url(),
      errorType: err.name || 'Unknown'
    });
  }
}

// Helper function to handle native SELECT elements
async function handleNativeSelect(selectElement, cmd, ctx, resolvedOptionSelector) {
  try {
    // Get all options
    const options = await selectElement.$$eval('option', opts =>
      opts.map((opt, index) => ({
        value: opt.value,
        text: opt.textContent.trim(),
        index: index
      }))
    );

    console.log('debug', 'Found options in native select', { count: options.length });

    // Find the matching option
    let optionToSelect = null;
    const selectionMethod = cmd.selectionMethod || 'auto';

    if (selectionMethod === 'auto' || selectionMethod === 'text') {
      optionToSelect = options.find(opt => opt.text === resolvedOptionSelector);
    }

    if (!optionToSelect && (selectionMethod === 'auto' || selectionMethod === 'value')) {
      optionToSelect = options.find(opt => opt.value === resolvedOptionSelector);
    }

    if (!optionToSelect && selectionMethod === 'contains') {
      optionToSelect = options.find(opt => opt.text.includes(resolvedOptionSelector));
    }

    if (!optionToSelect) {
      return ctx.createErrorResponse(cmd, 'option_not_found',
        `Option "${resolvedOptionSelector}" not found in select element`, {
          availableOptions: options.map(opt => `${opt.text} (value: ${opt.value})`),
          suggestion: 'Check the option text or value'
        });
    }

    // Select the option
    await selectElement.selectOption({ value: optionToSelect.value });

    // Dispatch change event
    await selectElement.evaluate(el => {
      el.dispatchEvent(new Event('change', { bubbles: true }));
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });

    console.log('info', 'Successfully selected option from native select', {
      option: optionToSelect.text,
      value: optionToSelect.value
    });

    return {
      id: cmd.id,
      actionId: cmd.id,
      status: 'passed',
      selectedOption: optionToSelect.text,
      selectedValue: optionToSelect.value,
      dropdownType: 'native'
    };

  } catch (err) {
    return ctx.createErrorResponse(cmd, 'native_select_failed', err.message);
  }
}

// Helper functions to find options
async function findOptionByText(container, text) {
  // Try exact match with role="option"
  let option = await container.$(`[role="option"]:text-is("${text}")`).catch(() => null);
  if (option) return option;

  // Try as generic clickable with exact text
  option = await container.$(`button:text-is("${text}"), li:text-is("${text}")`).catch(() => null);
  if (option) return option;

  // Try XPath for exact text match
  option = await container.$(`xpath=.//*[self::*[@role="option"] or self::li or self::button][normalize-space(.)="${text}"]`).catch(() => null);
  return option;
}

async function findOptionByValue(container, value) {
  // Try data-value attribute
  let option = await container.$(`[role="option"][data-value="${value}"]`).catch(() => null);
  if (option) return option;

  // Try value attribute
  option = await container.$(`[role="option"][value="${value}"]`).catch(() => null);
  if (option) return option;

  // Try aria-label
  option = await container.$(`[role="option"][aria-label="${value}"]`).catch(() => null);
  return option;
}

async function findOptionByContains(container, text) {
  // Try role="option" with text content
  let option = await container.$(`[role="option"]:has-text("${text}")`).catch(() => null);
  if (option) return option;

  // Try generic clickable with text
  option = await container.$(`button:has-text("${text}"), li:has-text("${text}")`).catch(() => null);
  if (option) return option;

  // Try XPath contains
  option = await container.$(`xpath=.//*[self::*[@role="option"] or self::li or self::button][contains(normalize-space(.), "${text}")]`).catch(() => null);
  return option;
}

async function findOptionBySelector(container, selector) {
  return await container.$(selector).catch(() => null);
}

async function getAvailableOptions(container) {
  try {
    // Get text from various option-like elements
    const options = await container.$$eval(
      '[role="option"], [role="menuitem"], li[data-value], button[data-value], .dropdown-item',
      els => els
        .map(el => el.textContent.trim())
        .filter(text => text && text.length > 0)
    );

    // Remove duplicates
    return [...new Set(options)];
  } catch (e) {
    return [];
  }
}
