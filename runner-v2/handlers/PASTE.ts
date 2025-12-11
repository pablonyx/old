import type { CommandPayload, RunResult } from "../core/protocol.js";
import type { RunnerContext } from "../core/context.js";

export const verb = "PASTE";

interface PasteArgs {
  targetDescription?: string;
  selector?: string;
  pasteMethod?: "keyboard" | "direct" | "replace";
  clearFirst?: boolean;
  fromVariable?: string;
  timeout?: number;
}

export async function execute(cmd: CommandPayload, ctx: RunnerContext): Promise<RunResult> {
  const args = cmd.args as unknown as PasteArgs;

  try {
    // Get selector
    let selector: string;
    if (args.selector) {
      selector = ctx.interpolateString(args.selector, {});
    } else if (args.targetDescription) {
      selector = await ctx.locateElement(args.targetDescription);
    } else {
      throw new Error("Either selector or targetDescription is required");
    }

    // Find the element
    const element = await ctx.page.$(selector);
    if (!element) {
      throw new Error(`Element not found: ${selector}`);
    }

    // Check if element is editable
    const elementInfo = await element.evaluate((el) => {
      const tagName = el.tagName.toLowerCase();
      const isContentEditable = 'isContentEditable' in el ? (el as HTMLElement).isContentEditable : false;
      const isInput = tagName === "input" || tagName === "textarea";
      const isDisabled = (el as HTMLInputElement).disabled;
      const isReadonly = (el as HTMLInputElement).readOnly;

      return {
        tagName,
        isEditable: isContentEditable || isInput,
        isDisabled,
        isReadonly,
        type: (el as HTMLInputElement).type,
      };
    });

    if (!elementInfo.isEditable) {
      throw new Error(`Element is not editable: ${elementInfo.tagName}`);
    }

    if (elementInfo.isDisabled) {
      throw new Error("Element is disabled and cannot accept input");
    }

    if (elementInfo.isReadonly) {
      throw new Error("Element is readonly and cannot accept input");
    }

    // Focus the element
    await element.focus();

    // Get the paste method (default to keyboard)
    const pasteMethod = args.pasteMethod || "keyboard";

    // Handle fromVariable if specified
    let contentToPaste: string | undefined;
    if (args.fromVariable) {
      // Interpolate the variable to get its value
      contentToPaste = ctx.interpolateString(`{{${args.fromVariable}}}`, {});
      if (!contentToPaste || contentToPaste === `{{${args.fromVariable}}}`) {
        throw new Error(`Variable ${args.fromVariable} not found or has no value`);
      }
    }

    // Clear if requested (for all methods)
    if (args.clearFirst) {
      await element.fill("");
    }

    // Perform paste operation based on method
    switch (pasteMethod) {
      case "direct":
        if (!contentToPaste) {
          throw new Error("direct paste method requires fromVariable to be specified");
        }
        // Type the content directly
        await element.type(contentToPaste);
        break;

      case "replace":
        if (!contentToPaste) {
          throw new Error("replace paste method requires fromVariable to be specified");
        }
        // Replace entire content
        await element.fill(contentToPaste);
        break;

      case "keyboard":
      default:
        // If we have content from a variable, put it in clipboard first
        if (contentToPaste) {
          // Set clipboard content through browser context
          await ctx.page.evaluate(async (text) => {
            if (navigator.clipboard && navigator.clipboard.writeText) {
              await navigator.clipboard.writeText(text);
            }
          }, contentToPaste);
          await ctx.page.waitForTimeout(100);
        }

        // Use keyboard shortcut for paste
        const isMac = await ctx.page.evaluate(() => navigator.platform.toUpperCase().indexOf('MAC') >= 0);
        const pasteKey = isMac ? "Meta+V" : "Control+V";
        await ctx.page.keyboard.press(pasteKey);
        break;
    }

    // Wait for paste to complete
    await ctx.page.waitForTimeout(100);
    await ctx.waitDomSettle();

    // Get the new value
    const newValue = await element.evaluate((el) => {
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
        return el.value;
      } else {
        return el.textContent || "";
      }
    });

    // Cache the selector if using targetDescription
    const cacheKey = args.targetDescription
      ? await ctx.elementCache.set(`${ctx.page.url()}:${args.targetDescription}`, selector, {
          tagName: elementInfo.tagName,
          isVisible: true,
        })
      : undefined;

    ctx.logger.info("Pasted content into element", {
      selector,
      newValueLength: newValue.length,
      clearFirst: args.clearFirst,
      pasteMethod,
      fromVariable: args.fromVariable,
    });

    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "passed",
      cacheKey,
      store: {
        pastedValue: newValue,
        pastedLength: newValue.length,
      },
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    ctx.logger.error("PASTE failed", { error: errorMessage, args });

    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "error",
      error: errorMessage,
    };
  }
}
