import type { CommandPayload, RunResult } from "../core/protocol.js";
import type { RunnerContext } from "../core/context.js";

export const verb = "ELEMENT_CHECK";

interface ElementCheckArgs {
  targetDescription?: string;
  selector?: string;
  checks: {
    exists?: boolean;
    visible?: boolean;
    text?: string;
    textContains?: string;
    textRegex?: string;
    count?: number;
    countMin?: number;
    countMax?: number;
    attribute?: { name: string; value: string };
    cssProperty?: { name: string; value: string };
    enabled?: boolean;
    checked?: boolean;
    selected?: boolean;
  };
  timeout?: number;
}

export async function execute(cmd: CommandPayload, ctx: RunnerContext): Promise<RunResult> {
  const args = cmd.args as unknown as ElementCheckArgs;

  try {
    // Get selector
    let selector: string | null = null;
    if (args.selector) {
      selector = ctx.interpolateString(args.selector, {});
    } else if (args.targetDescription) {
      try {
        selector = await ctx.locateElement(args.targetDescription);
      } catch {
        // Element not found, which might be expected if checking exists: false
        if (args.checks.exists === false) {
          selector = null;
        } else {
          throw new Error(`Element not found: ${args.targetDescription}`);
        }
      }
    } else {
      throw new Error("Either selector or targetDescription is required");
    }

    const checks = args.checks || {};
    const errors: string[] = [];

    // Handle exists check
    if ("exists" in checks) {
      const elements = selector ? await ctx.page.$$(selector) : [];
      const exists = elements.length > 0;
      if (exists !== checks.exists) {
        errors.push(`Expected exists=${checks.exists}, but got ${exists}`);
      }

      // If expecting not to exist, and it doesn't, that's a pass
      if (!checks.exists && !exists) {
        return {
          id: cmd.id,
          verb: cmd.verb,
          status: "passed",
          store: { elementExists: false },
        };
      }
    }

    // Get all matching elements
    const elements = selector ? await ctx.page.$$(selector) : [];

    // Count checks
    if ("count" in checks && elements.length !== checks.count) {
      errors.push(`Expected count=${checks.count}, but found ${elements.length}`);
    }
    if ("countMin" in checks && checks.countMin !== undefined && elements.length < checks.countMin) {
      errors.push(`Expected at least ${checks.countMin} elements, but found ${elements.length}`);
    }
    if ("countMax" in checks && checks.countMax !== undefined && elements.length > checks.countMax) {
      errors.push(`Expected at most ${checks.countMax} elements, but found ${elements.length}`);
    }

    // If no elements found and we're checking properties, that's an error
    if (elements.length === 0 && Object.keys(checks).some(k => !["exists", "count", "countMin", "countMax"].includes(k))) {
      throw new Error(`No elements found matching selector: ${selector}`);
    }

    // Check properties on the first element
    if (elements.length > 0) {
      const element = elements[0]!;

      // Visibility check
      if ("visible" in checks) {
        const isVisible = await element.isVisible();
        if (isVisible !== checks.visible) {
          errors.push(`Expected visible=${checks.visible}, but got ${isVisible}`);
        }
      }

      // Text checks
      const textContent = await element.textContent();
      if ("text" in checks && checks.text) {
        const expectedText = ctx.interpolateString(checks.text, {});
        if (textContent !== expectedText) {
          errors.push(`Expected text="${expectedText}", but got "${textContent}"`);
        }
      }
      if ("textContains" in checks && checks.textContains) {
        const expectedContains = ctx.interpolateString(checks.textContains, {});
        if (textContent && !textContent.includes(expectedContains)) {
          errors.push(`Expected text to contain "${expectedContains}", but got "${textContent}"`);
        }
      }
      if ("textRegex" in checks && checks.textRegex && textContent) {
        try {
          const regex = new RegExp(checks.textRegex);
          if (!regex.test(textContent)) {
            errors.push(`Expected text to match regex "${checks.textRegex}", but got "${textContent}"`);
          }
        } catch {
          errors.push(`Invalid regex: ${checks.textRegex}`);
        }
      }

      // Attribute check
      if (checks.attribute) {
        const attrValue = await element.getAttribute(checks.attribute.name);
        const expectedValue = ctx.interpolateString(checks.attribute.value, {});
        if (attrValue !== expectedValue) {
          errors.push(`Expected ${checks.attribute.name}="${expectedValue}", but got "${attrValue}"`);
        }
      }

      // CSS property check
      if (checks.cssProperty) {
        const cssValue = await element.evaluate((el, propName) => {
          return window.getComputedStyle(el).getPropertyValue(propName);
        }, checks.cssProperty.name);

        if (cssValue !== checks.cssProperty.value) {
          errors.push(`Expected ${checks.cssProperty.name}="${checks.cssProperty.value}", but got "${cssValue}"`);
        }
      }

      // State checks
      if ("enabled" in checks) {
        const isEnabled = await element.isEnabled();
        if (isEnabled !== checks.enabled) {
          errors.push(`Expected enabled=${checks.enabled}, but got ${isEnabled}`);
        }
      }

      if ("checked" in checks) {
        const isChecked = await element.isChecked().catch(() => false);
        if (isChecked !== checks.checked) {
          errors.push(`Expected checked=${checks.checked}, but got ${isChecked}`);
        }
      }

      if ("selected" in checks) {
        const isSelected = await element.evaluate((el) => {
          if (el instanceof HTMLOptionElement) {
            return el.selected;
          }
          return el.getAttribute("aria-selected") === "true";
        });
        if (isSelected !== checks.selected) {
          errors.push(`Expected selected=${checks.selected}, but got ${isSelected}`);
        }
      }
    }

    // Return result
    if (errors.length > 0) {
      return {
        id: cmd.id,
        verb: cmd.verb,
        status: "error",
        error: `Element check failed:\n${errors.join("\n")}`,
      };
    }

    // Cache selector if using targetDescription
    const cacheKey = args.targetDescription && selector
      ? await (async () => {
          const isVisible = elements.length > 0 ? await elements[0]!.isVisible() : false;
          return ctx.elementCache.set(`${ctx.page.url()}:${args.targetDescription}`, selector, {
            isVisible,
          });
        })()
      : undefined;

    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "passed",
      cacheKey,
      store: {
        elementCount: elements.length,
        checksPerformed: Object.keys(checks),
      },
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    ctx.logger.error("ELEMENT_CHECK failed", { error: errorMessage, args });

    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "error",
      error: errorMessage,
    };
  }
}
