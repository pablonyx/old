/**
 * Human-like timing utilities for bot detection avoidance
 */

/**
 * Generate a random number between min and max (inclusive)
 */
export function random(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

/**
 * Delay execution for a given number of milliseconds
 */
export function delay(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Human-like delay with randomization
 * @param baseMs Base delay in milliseconds
 * @param variance Variance percentage (0-100)
 */
export async function humanDelay(baseMs: number, variance: number = 30): Promise<void> {
  const varianceAmount = (baseMs * variance) / 100;
  const actualDelay = baseMs + random(-varianceAmount, varianceAmount);
  await delay(Math.max(0, actualDelay));
}

/**
 * Delay ranges for different action types
 */
export const HumanTiming = {
  /**
   * Time between seeing something and clicking it
   */
  beforeClick: () => humanDelay(300, 40), // 180-420ms

  /**
   * Time between clicking and next action
   */
  afterClick: () => humanDelay(500, 30), // 350-650ms

  /**
   * Time between keystrokes when typing
   */
  betweenKeystrokes: () => humanDelay(120, 50), // 60-180ms

  /**
   * Time before starting to type after clicking input
   */
  beforeTyping: () => humanDelay(400, 35), // 260-540ms

  /**
   * Time to "read" text before proceeding
   * @param wordCount Approximate number of words
   */
  readingTime: (wordCount: number = 10) => {
    // Average reading speed: 200-250 words per minute
    const baseTime = (wordCount / 230) * 60 * 1000; // Convert to ms
    return humanDelay(baseTime, 25);
  },

  /**
   * Time to wait after page navigation
   */
  afterNavigation: () => humanDelay(1000, 30), // 700-1300ms

  /**
   * Time to scan/look at page before first action
   */
  pageScanning: () => humanDelay(800, 40), // 480-1120ms

  /**
   * Mouse movement duration (for future use with mouse path simulation)
   * @param distance Pixel distance of movement
   */
  mouseMovement: (distance: number) => {
    // Human mouse movement: ~1000 pixels per second
    const baseTime = (distance / 1000) * 1000;
    return Math.max(100, baseTime + random(-50, 150));
  },

  /**
   * Time before scrolling
   */
  beforeScroll: () => humanDelay(200, 40), // 120-280ms

  /**
   * Small micro-pause between rapid actions
   */
  microPause: () => humanDelay(50, 60), // 20-80ms
};

/**
 * Simulate realistic typing with variable speed and occasional pauses
 */
export async function typeWithHumanTiming(
  page: any,
  selector: string,
  text: string,
  options: {
    clearFirst?: boolean;
    initialDelay?: boolean;
  } = {}
): Promise<void> {
  if (options.clearFirst) {
    await page.click(selector, { clickCount: 3 }); // Triple click to select all
    await HumanTiming.microPause();
    await page.keyboard.press('Backspace');
  }

  if (options.initialDelay !== false) {
    await HumanTiming.beforeTyping();
  }

  // Type character by character with realistic timing
  for (let i = 0; i < text.length; i++) {
    await page.keyboard.type(text[i]);

    // Occasional longer pauses (thinking/correcting)
    if (i > 0 && i % random(8, 15) === 0) {
      await humanDelay(random(300, 800));
    } else {
      await HumanTiming.betweenKeystrokes();
    }
  }
}

/**
 * Click with human-like timing
 */
export async function clickWithHumanTiming(
  page: any,
  selector: string,
  options: {
    preDelay?: boolean;
    postDelay?: boolean;
  } = {}
): Promise<void> {
  if (options.preDelay !== false) {
    await HumanTiming.beforeClick();
  }

  await page.click(selector);

  if (options.postDelay !== false) {
    await HumanTiming.afterClick();
  }
}
