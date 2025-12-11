import { findElement, isElementVisible, getElementInfo } from './element-selector-utilities.js';

export const command = 'copy';

export async function handler(cmd, ctx) {
  const { selector, method = 'element', storeAs } = cmd;

  try {
    let textToCopy = '';

    switch (method) {
      case 'element':
        if (!selector) {
          return ctx.createErrorResponse(cmd, 'missing_selector', 'Element selector is required for element copy method');
        }

        const result = await findElement(ctx.page, selector, ctx.cache, {
          timeout: 5000,
          waitForSelector: true,
          log: ctx.log.bind(ctx)
        });

        if (!result.found) {
          return ctx.createErrorResponse(cmd, 'element_not_found', `Could not find element: ${selector}`);
        }

        textToCopy = await result.element.evaluate(el => {
          // Try different ways to get text content
          if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
            return el.value || '';
          }
          return el.textContent || el.innerText || '';
        });
        break;

      case 'selection':
        // Copy current text selection
        textToCopy = await ctx.page.evaluate(() => window.getSelection().toString());
        break;

      case 'all':
        // Select all and copy (Ctrl+A, Ctrl+C)
        const isMac = process.platform === 'darwin';
        const modifier = isMac ? 'Meta' : 'Control';

        await ctx.page.keyboard.down(modifier);
        await ctx.page.keyboard.press('KeyA');
        await ctx.page.keyboard.up(modifier);

        await ctx.page.keyboard.down(modifier);
        await ctx.page.keyboard.press('KeyC');
        await ctx.page.keyboard.up(modifier);

        // Store in context for PASTE to use
        ctx.clipboardContent = await ctx.page.evaluate(() => window.getSelection().toString());
        textToCopy = ctx.clipboardContent;
        break;
    }

    // Store in variable if requested
    if (storeAs) {
      ctx.variables = ctx.variables || {};
      ctx.variables[storeAs] = textToCopy;
    }

    // Also store in clipboard context for subsequent PASTE
    ctx.clipboardContent = textToCopy;

    return {
      status: 'ok',
      message: `Copied ${textToCopy.length} characters`,
      copiedText: textToCopy.substring(0, 100) + (textToCopy.length > 100 ? '...' : ''),
      storedAs: storeAs
    };

  } catch (err) {
    return ctx.createErrorResponse(cmd, 'copy_failed', `Failed to copy: ${err.message}`);
  }
}
