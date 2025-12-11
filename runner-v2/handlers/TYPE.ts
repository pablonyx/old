import type { CommandPayload, RunResult, RunnerError } from "../core/protocol.js";
import { RunnerErrorCode } from "../core/protocol.js";
import type { RunnerContext } from "../core/context.js";
import { mapErrorToRunnerError } from "../core/errorMapper.js";
import { HumanTiming, humanDelay } from "../utils/humanTiming.js";

export const verb = "TYPE";

interface TypeArgs {
  targetDescription?: string;
  selector?: string;
  text?: string;
  value?: string; // Added for backward compatibility
  clearFirst?: boolean;
  replaceContent?: boolean;
  pressEnter?: boolean;
  delay?: number;
  timeout?: number;
  cache?: {
    selector?: string;
    [key: string]: any;
  };
}

export async function execute(cmd: CommandPayload, ctx: RunnerContext): Promise<RunResult> {
  const args = cmd.args as unknown as TypeArgs;

  // Debug logging to understand the full command structure
  ctx.logger.info("TYPE handler received command", {
    cmdId: cmd.id,
    verb: cmd.verb,
    hasTargetDescription: !!args.targetDescription,
    targetDescription: args.targetDescription,
    hasCache: !!args.cache,
    cacheSelector: args.cache?.selector,
    hasSelector: !!args.selector,
    selector: args.selector,
    fullArgs: JSON.stringify(args, null, 2),
    executionMode: ctx.executionMode
  });

  try {
    // Accept both 'text' and 'value' for backward compatibility
    const text = args.text || args.value;

    if (!text) {
      const error: RunnerError = {
        code: RunnerErrorCode.INVALID_ARGUMENT,
        message: "text is required",
        details: {
          verb: "TYPE",
          suggestion: "Provide either a 'text' or 'value' argument",
        },
      };
      throw error;
    }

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
        message: "Either selector, targetDescription, or cache.selector is required",
        details: {
          verb: "TYPE",
          suggestion: "Provide either a 'selector', 'targetDescription', or 'cache.selector' argument",
        },
      };
      throw error;
    }

    // Check if element was found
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
    const isVisible = await element.isVisible();
    if (!isVisible) {
      const error: RunnerError = {
        code: RunnerErrorCode.ELEMENT_NOT_VISIBLE,
        message: `Element is not visible: ${selector}`,
        details: {
          selector,
          suggestion: "Wait for the element to become visible",
        },
      };
      throw error;
    }

    const isEnabled = await element.isEnabled();
    if (!isEnabled) {
      const error: RunnerError = {
        code: RunnerErrorCode.ELEMENT_NOT_ENABLED,
        message: `Element is not enabled: ${selector}`,
        details: {
          selector,
          suggestion: "Wait for the element to become enabled",
        },
      };
      throw error;
    }

    // Check if it's an input element
    const tagName = await element.evaluate((el: Element) => el.tagName.toLowerCase());
    const isInput = ["input", "textarea", "select"].includes(tagName);
    if (!isInput) {
      // Check if it's contenteditable
      const isContentEditable = await element.evaluate((el: HTMLElement) => el.isContentEditable);
      if (!isContentEditable) {
        ctx.logger.warn("Element may not be typeable", { selector, tagName });
      }
    }

    // Add human-like delay before focusing in background mode
    if (ctx.executionMode === 'background') {
      await HumanTiming.beforeTyping();
    }

    // Focus the element
    await element.focus();

    // Clear existing content if requested (support both clearFirst and replaceContent for compatibility)
    if (args.clearFirst || args.replaceContent) {
      // Triple click to select all, then delete
      await element.click({ clickCount: 3 });
      await ctx.page.keyboard.press("Delete");
    }

    // Interpolate variables in the text
    const textToType = ctx.interpolateString(text, {});

    /**
     * IMPORTANT: Handle pressEnter specially to avoid "execution context destroyed" errors
     * When typing in a password field or search box with pressEnter:true, the form submission
     * often causes navigation which destroys the page context. We need to collect all element
     * data BEFORE pressing Enter to avoid trying to access destroyed elements.
     */
    // Get element data BEFORE typing (in case pressEnter causes navigation)
    let finalValue: string | null = null;
    let boundingBox: any = null;
    let attributes: Record<string, string> = {};

    // If pressEnter is true, collect all data before typing to avoid execution context errors
    if (args.pressEnter) {
      boundingBox = await element.boundingBox();
      attributes = await element.evaluate((el) => {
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
    }

    // Check execution context for typing speed preference
    let typingSpeed: 'human' | 'fast' | 'instant' = 'human';
    if (process.env['EXECUTION_CONTEXT']) {
      try {
        const executionContext = JSON.parse(process.env['EXECUTION_CONTEXT']);
        typingSpeed = executionContext.typing_speed || (ctx.executionMode === 'background' ? 'human' : 'fast');
      } catch (e) {
        // Fallback to default behavior
        typingSpeed = ctx.executionMode === 'background' ? 'human' : 'fast';
      }
    } else {
      typingSpeed = ctx.executionMode === 'background' ? 'human' : 'fast';
    }

    // Type the text with appropriate delays based on typing speed
    if (typingSpeed === 'human') {
      // Use human-like character-by-character typing
      for (let i = 0; i < textToType.length; i++) {
        await ctx.page.keyboard.type(textToType[i] || '');

        // Occasional longer pauses (thinking/correcting)
        if (i > 0 && i % Math.floor(Math.random() * 7 + 8) === 0) {
          await humanDelay(Math.random() * 500 + 300, 30);
        } else {
          await HumanTiming.betweenKeystrokes();
        }
      }
    } else if (typingSpeed === 'instant' || (typingSpeed === 'fast' && !args.delay)) {
      // Instant typing using fill
      await element.fill(textToType);
    } else if (args.delay) {
      // Fast typing with custom delay
      await element.type(textToType, { delay: args.delay });
    } else {
      // Fast typing without delay
      await element.fill(textToType);
    }

    // If not pressing Enter, get the final value and element data now
    if (!args.pressEnter) {
      // Wait for DOM to settle
      await ctx.waitDomSettle();

      finalValue = await element.inputValue().catch(() => null);
      boundingBox = await element.boundingBox();
      attributes = await element.evaluate((el) => {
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
    } else {
      // Get the typed value before pressing Enter
      finalValue = textToType;
    }

    // Press Enter if requested (do this LAST to avoid execution context errors)
    if (args.pressEnter) {
      await ctx.page.keyboard.press("Enter");
      // Don't wait for DOM settle after Enter as it might cause navigation
    }

    // Cache the selector for future use
    const cacheKey = args.targetDescription
      ? await ctx.elementCache.set(`${ctx.page.url()}:${args.targetDescription}`, selector, {
          tagName,
          value: finalValue || "",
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
        typedValue: finalValue || undefined,
        // Note: If pressEnter caused navigation, element data was collected before navigation
        ...(args.pressEnter && { navigationLikely: true }),
      },
    };
  } catch (error) {
    // If it's already a RunnerError, use it directly
    if (error && typeof error === 'object' && 'code' in error && 'message' in error) {
      const runnerError = error as RunnerError;
      ctx.logger.error("Type failed", {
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
      verb: "TYPE",
      ...args,
    };
    context['selector'] = args.selector || args.targetDescription;
    const runnerError = mapErrorToRunnerError(error, context);

    ctx.logger.error("Type failed", {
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
