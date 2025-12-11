import type { CommandPayload, RunResult } from "../core/protocol.js";
import type { RunnerContext } from "../core/context.js";

export const verb = "KEYUP";

export async function execute(cmd: CommandPayload, ctx: RunnerContext): Promise<RunResult> {
  const { key } = cmd.args;

  try {
    // Validate key
    if (typeof key !== 'string' || !key) {
      throw new Error('Invalid key: must be a non-empty string');
    }

    // Check if this is a printable character that was typed into an input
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

    // Skip key up for printable characters in input fields (they were typed, not pressed)
    if (isPrintableChar && focusedElement?.isInput) {
      ctx.logger.debug("Skipping key up for typed character", { key });
    } else {
      // For special keys or non-input elements, release the key
      await ctx.page.keyboard.up(key);
    }

    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "passed",
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);

    ctx.logger.error("Key up failed", {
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
