import type { CommandPayload, RunResult, RunnerError } from "../core/protocol.js";
import { RunnerErrorCode } from "../core/protocol.js";
import type { RunnerContext } from "../core/context.js";
import { mapErrorToRunnerError } from "../core/errorMapper.js";
import { HumanTiming } from "../utils/humanTiming.js";

export const verb = "CLICK";

interface ClickArgs {
  targetDescription?: string;
  selector?: string;
  targetType?: "description" | "coordinates";
  x?: number;
  y?: number;
  button?: "left" | "right" | "middle";
  clickCount?: number;
  modifiers?: Array<"Alt" | "Control" | "Meta" | "Shift">;
  position?: { x: number; y: number };
  force?: boolean;
  waitForNavigation?: boolean;
  pressEnter?: boolean;
  timeout?: number;
  cache?: {
    selector?: string;
    [key: string]: any;
  };
}

export async function execute(cmd: CommandPayload, ctx: RunnerContext): Promise<RunResult> {
  const args = cmd.args as ClickArgs;

  // Debug logging to understand the full command structure
  ctx.logger.info("CLICK handler received command", {
    cmdId: cmd.id,
    verb: cmd.verb,
    hasTargetDescription: !!args.targetDescription,
    targetDescription: args.targetDescription,
    hasCache: !!args.cache,
    cacheSelector: args.cache?.selector,
    hasSelector: !!args.selector,
    selector: args.selector,
    targetType: args.targetType,
    fullArgs: JSON.stringify(args, null, 2)
  });

  try {
    // Check if this is a coordinate-based click
    if (args.targetType === "coordinates" && typeof args.x === "number" && typeof args.y === "number") {
      ctx.logger.debug("Performing coordinate-based click", {
        x: args.x,
        y: args.y,
        button: args.button || "left"
      });

      // Prepare click options
      const clickOptions: Record<string, unknown> = {
        button: args.button || "left",
        clickCount: args.clickCount || 1,
      };

      if (args.modifiers) {
        clickOptions['modifiers'] = args.modifiers;
      }

      // Add human-like delay before clicking in background mode
      if (ctx.executionMode === 'background') {
        await HumanTiming.beforeClick();
      }

      // Perform the coordinate click
      if (args.waitForNavigation) {
        await Promise.all([
          ctx.page.waitForNavigation({ timeout: args.timeout || 30000 }),
          ctx.page.mouse.click(args.x, args.y, clickOptions),
        ]);
      } else {
        await ctx.page.mouse.click(args.x, args.y, clickOptions);
      }

      // Add human-like delay after clicking in background mode
      if (ctx.executionMode === 'background') {
        await HumanTiming.afterClick();
      }

      // Wait for DOM to settle
      await ctx.waitDomSettle();

      // Press Enter if requested
      if (args.pressEnter) {
        await ctx.page.keyboard.press("Enter");
        await ctx.page.waitForTimeout(100);
      }

      const currentUrl = ctx.page.url();
      return {
        id: cmd.id,
        verb: cmd.verb,
        status: "passed",
        store: {
          clickType: "coordinates",
          x: args.x,
          y: args.y,
          button: args.button || "left",
          url: currentUrl,  // Also in store for compatibility
          currentUrl,
        },
      };
    }

    // Otherwise, proceed with selector-based click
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

      ctx.logger.info("Cached selector result", {
        selector,
        elementFound: !!element,
        hasTargetDescription: !!args.targetDescription,
        targetDescriptionValue: args.targetDescription,
        willTryAIFallback: !element && !!args.targetDescription
      });

      // If cached selector failed and we have a targetDescription, fall back to AI
      if (!element && args.targetDescription) {
        ctx.logger.warn("Cached selector failed, falling back to AI location", {
          failedSelector: selector,
          targetDescription: args.targetDescription
        });
        try {
          selector = await ctx.locateElement(args.targetDescription);
          element = await ctx.page.$(selector);
          ctx.logger.info("AI fallback result", {
            newSelector: selector,
            elementFound: !!element
          });
        } catch (locateError) {
          // If AI location also fails, keep the original cached selector for error reporting
          ctx.logger.error("AI fallback also failed", { error: locateError });
        }
      } else if (!element && !args.targetDescription) {
        ctx.logger.warn("Cached selector failed but NO targetDescription available for AI fallback", {
          failedSelector: selector,
          cacheObject: args.cache,
          hasNaturalLanguageDescription: !!(args.cache as any)?.naturalLanguageDescription,
          naturalLanguageDescription: (args.cache as any)?.naturalLanguageDescription
        });

        // Check if we have naturalLanguageDescription in cache that we could use
        const nlDescription = (args.cache as any)?.naturalLanguageDescription;
        if (nlDescription) {
          ctx.logger.info("Found naturalLanguageDescription in cache, attempting AI fallback with it", {
            naturalLanguageDescription: nlDescription
          });
          try {
            selector = await ctx.locateElement(nlDescription);
            element = await ctx.page.$(selector);
            ctx.logger.info("AI fallback with naturalLanguageDescription result", {
              newSelector: selector,
              elementFound: !!element
            });
          } catch (locateError) {
            ctx.logger.error("AI fallback with naturalLanguageDescription also failed", { error: locateError });
          }
        }
      }
    } else if (args.selector) {
      selector = ctx.interpolateString(args.selector, {});
      element = await ctx.page.$(selector);
    } else if (args.targetDescription) {
      selector = await ctx.locateElement(args.targetDescription);
      element = await ctx.page.$(selector);
    } else {
      const error: RunnerError = {
        code: RunnerErrorCode.INVALID_ARGUMENT,
        message: "Either selector, targetDescription, cache.selector, or x,y coordinates are required",
        details: {
          verb: "CLICK",
          suggestion: "Provide either a 'selector', 'targetDescription', 'cache.selector', or use targetType='coordinates' with x,y values",
        },
      };
      throw error;
    }

    // If element not found and we might be in an automated context (AI_NL), retry
    // This handles cases where the page is still settling after navigation
    const isAiContext = cmd.id && (cmd.id.includes('_action_') || cmd.id.includes('_cached_'));
    if (!element && isAiContext) {
      ctx.logger.info("CLICK: Element not found in AI context, retrying with progressive delays...");
      const retryDelays = [500, 1000, 2000]; // Progressive delays

      for (let i = 0; i < retryDelays.length && !element; i++) {
        const delay = retryDelays[i];
        if (delay !== undefined) {
          await ctx.page.waitForTimeout(delay);
          element = await ctx.page.$(selector);
          if (element) {
            ctx.logger.info(`CLICK: Element found after ${i + 1} retry (${delay}ms delay)`);
          }
        }
      }
    }

    if (!element) {
      const error: RunnerError = {
        code: RunnerErrorCode.ELEMENT_NOT_FOUND,
        message: `Element not found: ${selector}`,
        details: {
          selector,
          targetDescription: args.targetDescription,
          suggestion: args.targetDescription
            ? "The element could not be found using the cached selector or AI location. The page may have changed."
            : "Check if the element exists and the selector is correct",
        },
      };
      throw error;
    }

    // Check if element is visible and enabled
    let isVisible = await element.isVisible();

    // In AI context, wait for visibility if element exists but isn't visible yet
    if (!isVisible && !args.force && isAiContext) {
      ctx.logger.info("CLICK: Element not visible in AI context, waiting for visibility...");
      try {
        // Wait up to 3 seconds for element to become visible
        await element.waitForElementState('visible', { timeout: 3000 });
        isVisible = true;
        ctx.logger.info("CLICK: Element became visible after waiting");
      } catch (e) {
        // Element still not visible after waiting
        isVisible = false;
        ctx.logger.debug("CLICK: Element did not become visible within timeout");
      }
    }

    if (!isVisible && !args.force) {
      const error: RunnerError = {
        code: RunnerErrorCode.ELEMENT_NOT_VISIBLE,
        message: `Element is not visible: ${selector}`,
        details: {
          selector,
          suggestion: "Wait for the element to become visible or use force: true",
        },
      };
      throw error;
    }

    const isEnabled = await element.isEnabled();
    if (!isEnabled && !args.force) {
      const error: RunnerError = {
        code: RunnerErrorCode.ELEMENT_NOT_ENABLED,
        message: `Element is not enabled: ${selector}`,
        details: {
          selector,
          suggestion: "Wait for the element to become enabled or check the page state",
        },
      };
      throw error;
    }

    // Security check: Prevent clicking on file:// links
    const href = await element.evaluate((el) => {
      if (el instanceof HTMLAnchorElement) {
        return el.href;
      }
      // Check if parent is a link
      const parent = el.closest('a');
      return parent ? parent.href : null;
    });

    if (href && href.toLowerCase().startsWith("file://")) {
      const error: RunnerError = {
        code: RunnerErrorCode.SECURITY_VIOLATION,
        message: "Clicking on file:// links is not allowed for security reasons",
        details: {
          selector,
          url: href,
          suggestion: "Use HTTP(S) URLs instead of file:// URLs",
        },
      };
      throw error;
    }

    // Scroll element into view
    await element.scrollIntoViewIfNeeded();

    /* ─── Capture metadata BEFORE click (safe even if page navigates) ─── */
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

    // Prepare click options
    const clickOptions: Record<string, unknown> = {
      button: args.button || "left",
      clickCount: args.clickCount || 1,
      force: args.force || false,
      timeout: args.timeout || 30000,
    };

    if (args.modifiers) {
      clickOptions['modifiers'] = args.modifiers;
    }

    if (args.position) {
      clickOptions['position'] = args.position;
    }

    // Add human-like delay before clicking in background mode
    if (ctx.executionMode === 'background') {
      await HumanTiming.beforeClick();
    }

    // Perform the click
    if (args.waitForNavigation) {
      await Promise.all([
        ctx.page.waitForNavigation({ timeout: args.timeout || 30000 }),
        element.click(clickOptions),
      ]);
    } else {
      await element.click(clickOptions);
    }

    // Add human-like delay after clicking in background mode
    if (ctx.executionMode === 'background') {
      await HumanTiming.afterClick();
    }

    // Wait for DOM to settle
    await ctx.waitDomSettle();

    // Press Enter if requested
    if (args.pressEnter) {
      await ctx.page.keyboard.press("Enter");
      await ctx.page.waitForTimeout(100);
    }

    // Cache the selector for future use
    const cacheKey = args.targetDescription
      ? await (async () => {
          const tagName = await element.evaluate((el) => el.tagName.toLowerCase());
          const textContent = await element.textContent() || "";
          return ctx.elementCache.set(`${ctx.page.url()}:${args.targetDescription}`, selector, {
            tagName,
            textContent,
            isVisible: true,
          });
        })()
      : undefined;

    const currentUrl = ctx.page.url();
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
        url: currentUrl,  // Also in store for compatibility
        currentUrl,
      },
    };
  } catch (error) {
    // If it's already a RunnerError, use it directly
    if (error && typeof error === 'object' && 'code' in error && 'message' in error) {
      const runnerError = error as RunnerError;
      ctx.logger.error("Click failed", {
        error: runnerError.message,
        code: runnerError.code,
        args
      });

      return {
        id: cmd.id,
        verb: cmd.verb,
        status: "error",
        error: runnerError.message,
        errorDetails: runnerError,
      };
    }

    // Otherwise map the error
    const errorMessage = error instanceof Error ? error.message : String(error);
    const context: Record<string, unknown> = {
      verb: "CLICK",
      ...args,
    };
    if (args.selector || args.targetDescription) {
      context['selector'] = args.selector || args.targetDescription;
    }
    const runnerError = mapErrorToRunnerError(error, context);

    ctx.logger.error("Click failed", {
      error: errorMessage,
      code: runnerError.code,
      args
    });

    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "error",
      error: errorMessage,
      errorDetails: runnerError,
    };
  }
}
