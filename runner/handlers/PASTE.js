import { findElement, isElementVisible, getElementInfo } from './element-selector-utilities.js';

export const command = 'paste';

export async function handler(cmd, ctx) {
  const { method = 'keyboard', clearFirst = false, fromVariable } = cmd;

  // Interpolate variables in selector
  let selector;
  try {
    selector = ctx.interpolateString(cmd.selector);
  } catch (err) {
    return ctx.createErrorResponse(cmd, 'selector_template_error',
      `Failed to process selector template: ${err.message}`);
  }

  if (!selector) {
    return ctx.createErrorResponse(cmd, 'missing_selector', 'Target element selector is required');
  }

  try {
    const result = await findElement(ctx.page, selector, ctx.cache, {
      timeout: 5000,
      waitForSelector: true,
      log: ctx.log.bind(ctx)
    });

    if (!result.found) {
      return ctx.createErrorResponse(cmd, 'element_not_found', `Could not find element: ${selector}`);
    }

    const element = result.element;

    // Check if element is editable
    const isEditable = await element.evaluate(el => {
      return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.contentEditable === 'true';
    });

    if (!isEditable) {
      return ctx.createErrorResponse(cmd, 'not_editable', 'Target element is not an editable field');
    }

    // Focus the element
    await element.focus();

    // Clear field if requested
    if (clearFirst) {
      const isMac = process.platform === 'darwin';
      const modifier = isMac ? 'Meta' : 'Control';
      await ctx.page.keyboard.down(modifier);
      await ctx.page.keyboard.press('KeyA');
      await ctx.page.keyboard.up(modifier);
      await ctx.page.keyboard.press('Delete');
    }

    // Determine what to paste
    let textToPaste = '';

    // Priority order: text field > fromVariable > clipboard
    if (cmd.text) {
      // Interpolate variables in the text field
      try {
        textToPaste = ctx.interpolateString(cmd.text);
      } catch (err) {
        return ctx.createErrorResponse(cmd, 'text_template_error',
          `Failed to process text template: ${err.message}`);
      }
    } else if (fromVariable && ctx.variables && ctx.variables[fromVariable]) {
      textToPaste = String(ctx.variables[fromVariable]);
    } else if (ctx.clipboardContent) {
      textToPaste = ctx.clipboardContent;
    } else {
      return ctx.createErrorResponse(cmd, 'no_content',
        'No content to paste. Provide text field, use fromVariable, or use COPY step first');
    }

    // Paste based on method
    switch (method) {
      case 'keyboard':
        // Use Ctrl/Cmd+V
        const isMac = process.platform === 'darwin';
        const modifier = isMac ? 'Meta' : 'Control';

        // Set clipboard content for keyboard paste
        await ctx.page.evaluate((text) => {
          // Try to write to clipboard (may fail due to permissions)
          if (navigator.clipboard && navigator.clipboard.writeText) {
            return navigator.clipboard.writeText(text).catch(() => {
              // Fallback is handled below
            });
          }
        }, textToPaste);

        // Use keyboard shortcut
        await ctx.page.keyboard.down(modifier);
        await ctx.page.keyboard.press('KeyV');
        await ctx.page.keyboard.up(modifier);
        break;

      case 'direct':
        // Type the text directly
        await element.type(textToPaste);
        break;

      case 'replace':
        // Set value directly
        await element.evaluate((el, text) => {
          if ('value' in el) {
            el.value = text;
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));
          } else if (el.contentEditable === 'true') {
            el.textContent = text;
            el.dispatchEvent(new Event('input', { bubbles: true }));
          }
        }, textToPaste);
        break;
    }

    return {
      status: 'ok',
      message: `Pasted ${textToPaste.length} characters`,
      pastedText: textToPaste.substring(0, 100) + (textToPaste.length > 100 ? '...' : ''),
      method: method
    };

  } catch (err) {
    return ctx.createErrorResponse(cmd, 'paste_failed', `Failed to paste: ${err.message}`);
  }
}
