import type { CommandPayload, RunResult } from "../core/protocol.js";
import type { RunnerContext } from "../core/context.js";

export const verb = "SELECT";

interface SelectArgs {
  targetDescription?: string;
  selector?: string;
  selectionMethod?: "value" | "text" | "index";
  optionValue?: string;
  optionText?: string;
  optionIndex?: number;
  waitForChange?: boolean;
  timeout?: number;
  cache?: {
    selector?: string;
    [key: string]: any;
  };
}

export async function execute(cmd: CommandPayload, ctx: RunnerContext): Promise<RunResult> {
  const args = cmd.args as unknown as SelectArgs;

  try {
    // Get selector using cache, provided selector, or description
    let selector: string;
    let element = null;

    // Try cached selector first if available
    if (args.cache?.selector) {
      selector = ctx.interpolateString(args.cache.selector, {});
      ctx.logger.debug("Using cached selector from test_generator", {
        cachedSelector: args.cache.selector,
        targetDescription: args.targetDescription
      });
      element = await ctx.page.$(selector);

      // If cached selector failed and we have a targetDescription, fall back to AI
      if (!element && args.targetDescription) {
        ctx.logger.warn("Cached selector failed, falling back to AI location", {
          failedSelector: selector,
          targetDescription: args.targetDescription
        });
        try {
          selector = await ctx.locateElement(args.targetDescription);
          element = await ctx.page.$(selector);
        } catch (locateError) {
          // If AI location also fails, keep the original cached selector for error reporting
          ctx.logger.error("AI fallback also failed", { error: locateError });
        }
      }
    } else if (args.selector) {
      selector = ctx.interpolateString(args.selector, {});
      element = await ctx.page.$(selector);
    } else if (args.targetDescription) {
      selector = await ctx.locateElement(args.targetDescription);
      element = await ctx.page.$(selector);
    } else {
      throw new Error("Either selector, targetDescription, or cache.selector is required");
    }

    // Check if element was found
    if (!element) {
      const errorMsg = args.targetDescription
        ? `Select element could not be found using the cached selector or AI location. The page may have changed.`
        : `Select element not found: ${selector}`;
      throw new Error(errorMsg);
    }

    // Verify it's a select element
    const tagName = await element.evaluate((el: Element) => el.tagName.toLowerCase());
    if (tagName !== "select") {
      throw new Error(`Element is not a select: ${tagName}`);
    }

    // Get available options
    const options = await element.evaluate((el: HTMLSelectElement) => {
      return Array.from(el.options).map((opt, idx) => ({
        value: opt.value,
        text: opt.text,
        index: idx,
      }));
    });

    // Determine which option to select
    let optionValue: string | undefined;
    const selectionMethod = args.selectionMethod || "value";

    switch (selectionMethod) {
      case "value":
        if (!args.optionValue) {
          throw new Error("optionValue is required when selectionMethod is 'value'");
        }
        const valueOpt = options.find(opt => opt.value === args.optionValue);
        if (!valueOpt) {
          throw new Error(`Option with value "${args.optionValue}" not found. Available values: ${options.map(o => o.value).join(", ")}`);
        }
        optionValue = args.optionValue;
        break;

      case "text":
        if (!args.optionText) {
          throw new Error("optionText is required when selectionMethod is 'text'");
        }
        const textOpt = options.find(opt => opt.text === args.optionText);
        if (!textOpt) {
          throw new Error(`Option with text "${args.optionText}" not found. Available texts: ${options.map(o => o.text).join(", ")}`);
        }
        optionValue = textOpt.value;
        break;

      case "index":
        if (args.optionIndex === undefined) {
          throw new Error("optionIndex is required when selectionMethod is 'index'");
        }
        const indexOpt = options[args.optionIndex];
        if (!indexOpt) {
          throw new Error(`Option at index ${args.optionIndex} not found. Valid indices: 0-${options.length - 1}`);
        }
        optionValue = indexOpt.value;
        break;
    }

    // Select the option
    await element.selectOption(optionValue!);

    // Wait for any change events to process
    if (args.waitForChange !== false) {
      await ctx.page.waitForTimeout(100);
      await ctx.waitDomSettle();
    }

    // Get the selected value and text
    const selectedData = await element.evaluate((el: HTMLSelectElement) => {
      const selectedOption = el.options[el.selectedIndex];
      return selectedOption ? {
        value: selectedOption.value,
        text: selectedOption.text,
        index: el.selectedIndex,
      } : null;
    });

    /* ─── selector + attributes for agent cache ───────────────────── */
    const boundingBox = await element.boundingBox();
    const attributes = await element.evaluate((el) => {
      const attrs: Record<string,string> = {};
      for (let i = 0; i < el.attributes.length; i++) {
        const attr = el.attributes[i];
        if (attr) {
          attrs[attr.name] = attr.value;
        }
      }
      attrs['__tagName'] = el.tagName.toLowerCase();
      attrs['__text']    = (el.textContent || '').trim();
      return attrs;
    });

    // Cache the selector
    const cacheKey = args.targetDescription
      ? await ctx.elementCache.set(`${ctx.page.url()}:${args.targetDescription}`, selector, {
          tagName: "select",
          isVisible: true,
        })
      : undefined;

    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "passed",
      cacheKey,
      store: {
        selector,
        attributes,
        boundingBox,
        visible: true,
        enabled: true,
        ...(selectedData ? {
          selectedValue: selectedData.value,
          selectedText: selectedData.text,
          selectedIndex: selectedData.index,
        } : {}),
      },
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    ctx.logger.error("SELECT failed", { error: errorMessage, args });

    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "error",
      error: errorMessage,
    };
  }
}
