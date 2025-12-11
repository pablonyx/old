export const command = 'copyToClipboard';

export async function handler(cmd, ctx) {
  const { text, fromVariable, template } = cmd;

  try {
    let contentToCopy = '';

    // Determine what to copy based on priority
    if (template) {
      // Interpolate variables in template using standard format
      try {
        contentToCopy = ctx.interpolateString(template);
      } catch (err) {
        return ctx.createErrorResponse(cmd, 'template_error',
          `Failed to process template: ${err.message}`);
      }
    } else if (fromVariable) {
      // Copy from variable
      if (!ctx.variables || !ctx.variables[fromVariable]) {
        return ctx.createErrorResponse(cmd, 'variable_not_found', `Variable '${fromVariable}' not found`);
      }
      contentToCopy = String(ctx.variables[fromVariable]);
    } else if (text) {
      // Interpolate variables in text field
      try {
        contentToCopy = ctx.interpolateString(text);
      } catch (err) {
        return ctx.createErrorResponse(cmd, 'text_template_error',
          `Failed to process text template: ${err.message}`);
      }
    } else {
      return ctx.createErrorResponse(cmd, 'no_content', 'No content specified to copy');
    }

    // Copy to clipboard using page context
    const copied = await ctx.page.evaluate(async (text) => {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch (err) {
        // Fallback: create textarea and copy
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        textarea.style.top = '0';
        textarea.style.left = '0';
        document.body.appendChild(textarea);
        textarea.select();
        const success = document.execCommand('copy');
        document.body.removeChild(textarea);
        return success;
      }
    }, contentToCopy);

    if (!copied) {
      return ctx.createErrorResponse(cmd, 'clipboard_access_denied', 'Failed to access clipboard. Make sure the page has focus and clipboard permissions are granted.');
    }

    // Store in context for PASTE
    ctx.clipboardContent = contentToCopy;

    return {
      status: 'ok',
      message: `Copied ${contentToCopy.length} characters to clipboard`,
      copiedText: contentToCopy.substring(0, 100) + (contentToCopy.length > 100 ? '...' : ''),
      source: template ? 'template' : fromVariable ? 'variable' : 'text'
    };

  } catch (err) {
    return ctx.createErrorResponse(cmd, 'copy_failed', `Failed to copy to clipboard: ${err.message}`);
  }
}
