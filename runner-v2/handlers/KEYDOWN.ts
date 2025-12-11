import type { CommandPayload, RunResult } from "../core/protocol.js";
import type { RunnerContext } from "../core/context.js";

export const verb = "KEYDOWN";

export async function execute(cmd: CommandPayload, ctx: RunnerContext): Promise<RunResult> {
  const { key } = cmd.args;

  try {
    // Validate key
    if (typeof key !== 'string' || !key) {
      throw new Error('Invalid key: must be a non-empty string');
    }

    // Check if this is a printable character (single char, not a special key)
    const isPrintableChar = key.length === 1 && !cmd.args['ctrlKey'] && !cmd.args['metaKey'] && !cmd.args['altKey'];

    // Get the currently focused element
    const focusedElement = await ctx.page.evaluate(() => {
      const elem = document.activeElement;
      if (!elem) return null;

      const tagName = elem.tagName.toLowerCase();
      const isInput = tagName === 'input' || tagName === 'textarea';
      const isContentEditable = (elem as HTMLElement).isContentEditable;

      return {
        isInput: isInput || isContentEditable,
        tagName,
        type: (elem as HTMLInputElement).type || null,
      };
    });

    // If we have a printable character and a focused input element, type it instead
    if (isPrintableChar && focusedElement?.isInput) {
      ctx.logger.debug("Typing character into input field", { key });
      await ctx.page.keyboard.type(key);

      // Manually trigger input event to ensure recorder catches it
      await ctx.page.evaluate(() => {
        const activeElement = document.activeElement as HTMLInputElement | HTMLTextAreaElement;
        if (activeElement && 'value' in activeElement) {
          const event = new Event('input', { bubbles: true, cancelable: true });
          activeElement.dispatchEvent(event);
        }
      });
    } else {
      // For special keys or non-input elements, use the standard key down
      await ctx.page.keyboard.down(key);
    }

    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "passed",
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);

    ctx.logger.error("Key down failed", {
      id: cmd.id,
      error: errorMessage,
      key,
    });

    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "error",
      error: errorMessage,
    };
  }
}
