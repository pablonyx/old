import type { CommandPayload, RunResult } from "../core/protocol.js";
import type { RunnerContext } from "../core/context.js";

export const verb = "HOVER";

interface HoverArgs {
  targetDescription?: string;
  selector?: string;
  position?: { x: number; y: number };
  timeout?: number;
  cache?: {
    selector?: string;
    [key: string]: any;
  };
}

export async function execute(cmd: CommandPayload, ctx: RunnerContext): Promise<RunResult> {
  const args = cmd.args as unknown as HoverArgs;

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
        ? `Element could not be found using the cached selector or AI location. The page may have changed.`
        : `Element not found: ${selector}`;
      throw new Error(errorMsg);
    }

    // Check if element is visible
    const isVisible = await element.isVisible();
    if (!isVisible) {
      throw new Error(`Element is not visible: ${selector}`);
    }

    // Scroll element into view
    await element.scrollIntoViewIfNeeded();

    // Hover over the element
    if (args.position) {
      await element.hover({ position: args.position });
    } else {
      await element.hover();
    }

    // Wait for any hover effects or tooltips to appear
    await ctx.page.waitForTimeout(200);
    await ctx.waitDomSettle();

    // Get element info after hover
    const elementInfo = await element.evaluate((el: Element) => {
      const rect = el.getBoundingClientRect();
      const styles = window.getComputedStyle(el);

      return {
        tagName: el.tagName.toLowerCase(),
        text: el.textContent?.trim() || "",
        position: {
          x: rect.x + rect.width / 2,
          y: rect.y + rect.height / 2,
        },
        size: {
          width: rect.width,
          height: rect.height,
        },
        cursor: styles.cursor,
      };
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

    // Cache the selector for future use
    const cacheKey = args.targetDescription
      ? await ctx.elementCache.set(`${ctx.page.url()}:${args.targetDescription}`, selector, {
          tagName: elementInfo.tagName,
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
        hoveredElement: elementInfo,
      },
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    ctx.logger.error("HOVER failed", { error: errorMessage, args });

    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "error",
      error: errorMessage,
    };
  }
}
