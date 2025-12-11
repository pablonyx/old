import type { CommandPayload, RunResult } from "../core/protocol.js";
import type { RunnerContext } from "../core/context.js";

export const verb = "FIND_ELEMENTS";

interface FindElementsArgs {
  pattern: string;
}

export async function execute(cmd: CommandPayload, ctx: RunnerContext): Promise<RunResult> {
  try {
    const args = cmd.args as unknown as FindElementsArgs;

    if (!args.pattern) {
      throw new Error("pattern is required");
    }

    // Basic implementation that searches for elements by text content
    const elements = await ctx.page.evaluate((searchPattern) => {
      const results: any[] = [];
      const allElements = document.querySelectorAll('*');

      allElements.forEach((el: any) => {
        const text = el.textContent?.trim() || '';
        const value = el.value || '';
        const placeholder = el.placeholder || '';
        const ariaLabel = el.getAttribute('aria-label') || '';

        // Check if element matches pattern
        const combinedText = `${text} ${value} ${placeholder} ${ariaLabel}`.toLowerCase();
        if (combinedText.includes(searchPattern.toLowerCase())) {
          // Build a selector for the element
          let selector = '';
          if (el.id) {
            selector = `#${el.id}`;
          } else if (el.className && typeof el.className === 'string') {
            selector = `.${el.className.split(' ')[0]}`;
          } else {
            selector = el.tagName.toLowerCase();
          }

          results.push({
            selector,
            text: text.substring(0, 100),
            tagName: el.tagName.toLowerCase(),
            attributes: {
              id: el.id,
              class: el.className,
              type: el.type,
              name: el.name,
              'aria-label': ariaLabel,
              placeholder
            },
            visible: el.offsetParent !== null
          });
        }
      });

      return results;
    }, args.pattern);

    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "passed",
      store: {
        pattern: args.pattern,
        elements,
        count: elements.length
      }
    };
  } catch (error: any) {
    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "error",
      error: error.message || "Failed to find elements"
    };
  }
}
