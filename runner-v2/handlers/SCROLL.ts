import type { CommandPayload, RunResult } from "../core/protocol.js";
import type { RunnerContext } from "../core/context.js";

export const verb = "SCROLL";

interface ScrollArgs {
  targetDescription?: string;
  selector?: string;
  direction?: "up" | "down" | "left" | "right" | "top" | "bottom";
  amount?: number | string;
  unit?: "pixels" | "pages" | "element";
  scrollBy?: "pixels" | "viewport" | "end";
  behavior?: "auto" | "smooth" | "instant";
  waitAfter?: number | string;
  timeout?: number | string;
}

export async function execute(cmd: CommandPayload, ctx: RunnerContext): Promise<RunResult> {
  const args = cmd.args as unknown as ScrollArgs;

  try {
    const direction = args.direction || "down";
    // Convert amount to number if it's a string
    const amount = typeof args.amount === 'string' ? Number(args.amount) : (args.amount || 1);
    // Support both 'unit' and 'scrollBy' for compatibility, prefer scrollBy
    const unit = args.scrollBy ? (args.scrollBy === "viewport" ? "pages" : args.scrollBy === "end" ? "end" : "pixels") : (args.unit || "pages");
    // Default behavior as per spec is instant
    const behavior = args.behavior || "instant";
    // Convert waitAfter to number if it's a string
    const waitAfter = typeof args.waitAfter === 'string' ? Number(args.waitAfter) : (args.waitAfter || 100);

    // Validate numeric conversions
    if (isNaN(amount)) {
      throw new Error(`Invalid amount value: ${args.amount}`);
    }
    if (isNaN(waitAfter)) {
      throw new Error(`Invalid waitAfter value: ${args.waitAfter}`);
    }

    // Determine what to scroll
    let element: any = null;
    if (args.selector || args.targetDescription) {
      const selector = args.selector
        ? ctx.interpolateString(args.selector, {})
        : await ctx.locateElement(args.targetDescription!);

      element = await ctx.page.$(selector);
      if (!element) {
        throw new Error(`Element not found: ${selector}`);
      }
    }

    // Calculate scroll amounts
    let deltaX = 0;
    let deltaY = 0;

    if (unit === "pixels") {
      switch (direction) {
        case "up": deltaY = -amount; break;
        case "down": deltaY = amount; break;
        case "left": deltaX = -amount; break;
        case "right": deltaX = amount; break;
      }
    } else if (unit === "pages") {
      const viewport = ctx.page.viewportSize();
      if (!viewport) throw new Error("Could not get viewport size");

      // Use smaller viewport percentage for smoother scrolling
      const scrollFactor = 0.5; // Reduced from 0.8 for smoother scrolling
      switch (direction) {
        case "up": deltaY = -(viewport.height * scrollFactor * amount); break;
        case "down": deltaY = viewport.height * scrollFactor * amount; break;
        case "left": deltaX = -(viewport.width * scrollFactor * amount); break;
        case "right": deltaX = viewport.width * scrollFactor * amount; break;
      }
    } else if (unit === "element" && element) {
      // Scroll element into view
      await element.scrollIntoViewIfNeeded();

      // Cache the selector if using targetDescription
      if (args.targetDescription) {
        ctx.elementCache.set(`${ctx.page.url()}:${args.targetDescription}`, args.selector || "", {
          tagName: await element.evaluate((el: Element) => el.tagName.toLowerCase()),
          isVisible: true,
        });
      }

      return {
        id: cmd.id,
        verb: cmd.verb,
        status: "passed",
      };
    } else if (unit === "end" || direction === "top" || direction === "bottom") {
      // Handle top/bottom directions or scroll to end
      const scrollDirection = (direction === "top" || direction === "bottom") ? direction : direction;

      if (element) {
        // Scroll to end within element
        await element.evaluate((el: Element, dir: string) => {
          switch (dir) {
            case "down":
            case "bottom": el.scrollTop = el.scrollHeight; break;
            case "up":
            case "top": el.scrollTop = 0; break;
            case "right": el.scrollLeft = el.scrollWidth; break;
            case "left": el.scrollLeft = 0; break;
          }
        }, scrollDirection);
      } else {
        // Scroll to end of page
        await ctx.page.evaluate((dir: string) => {
          switch (dir) {
            case "down":
            case "bottom": window.scrollTo(0, document.body.scrollHeight); break;
            case "up":
            case "top": window.scrollTo(0, 0); break;
            case "right": window.scrollTo(document.body.scrollWidth, 0); break;
            case "left": window.scrollTo(0, 0); break;
          }
        }, scrollDirection);
      }

      // Wait after scroll as specified
      await ctx.page.waitForTimeout(waitAfter);
      // Skip DOM settle check as it often times out
      ctx.logger.debug("SCROLL: Skipping DOM settle check for end scroll");

      // Get final scroll position
      const scrollPosition = await ctx.page.evaluate(() => ({
        x: window.pageXOffset || document.documentElement.scrollLeft,
        y: window.pageYOffset || document.documentElement.scrollTop,
      }));

      return {
        id: cmd.id,
        verb: cmd.verb,
        status: "passed",
        store: {
          scrollX: scrollPosition.x,
          scrollY: scrollPosition.y,
        },
      };
    }

    // Get initial scroll position for debugging
    const initialScrollPosition = await ctx.page.evaluate(() => ({
      x: window.pageXOffset || document.documentElement.scrollLeft,
      y: window.pageYOffset || document.documentElement.scrollTop,
      maxY: document.documentElement.scrollHeight - window.innerHeight,
      maxX: document.documentElement.scrollWidth - window.innerWidth,
    }));

    ctx.logger.info("SCROLL: Initial position", {
      initialX: initialScrollPosition.x,
      initialY: initialScrollPosition.y,
      maxY: initialScrollPosition.maxY,
      maxX: initialScrollPosition.maxX,
      direction,
      amount,
      unit,
      deltaX,
      deltaY
    });

    // Perform the scroll
    if (element) {
      // Scroll within element
      await element.evaluate((el: Element, args: { dx: number; dy: number; smooth: string }) => {
        el.scrollBy({
          left: args.dx,
          top: args.dy,
          behavior: args.smooth as ScrollBehavior,
        });
      }, { dx: deltaX, dy: deltaY, smooth: behavior });
    } else {
      // Scroll the page
      await ctx.page.evaluate((args: { dx: number; dy: number; smooth: string }) => {
        // Store current position
        const currentY = window.pageYOffset || document.documentElement.scrollTop;
        const currentX = window.pageXOffset || document.documentElement.scrollLeft;

        // Calculate target position
        const targetX = currentX + args.dx;
        const targetY = currentY + args.dy;

        // Use scrollTo instead of scrollBy for more reliable scrolling
        window.scrollTo({
          left: targetX,
          top: targetY,
          behavior: args.smooth as ScrollBehavior,
        });
      }, { dx: deltaX, dy: deltaY, smooth: behavior });
    }

    // Wait after scroll as specified
    await ctx.page.waitForTimeout(waitAfter);

    // Skip DOM settle for scroll operations as it often times out on pages with animations
    // The waitAfter timeout should be sufficient
    ctx.logger.debug("SCROLL: Skipping DOM settle check");

    // Get final scroll position
    const scrollPosition = await ctx.page.evaluate(() => ({
      x: window.pageXOffset || document.documentElement.scrollLeft,
      y: window.pageYOffset || document.documentElement.scrollTop,
    }));

    ctx.logger.info("SCROLL: Final position", {
      finalX: scrollPosition.x,
      finalY: scrollPosition.y,
      deltaX: scrollPosition.x - initialScrollPosition.x,
      deltaY: scrollPosition.y - initialScrollPosition.y,
      expectedDeltaX: deltaX,
      expectedDeltaY: deltaY
    });

    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "passed",
      store: {
        scrollX: scrollPosition.x,
        scrollY: scrollPosition.y,
      },
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    ctx.logger.error("SCROLL failed", { error: errorMessage, args });

    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "error",
      error: errorMessage,
    };
  }
}
