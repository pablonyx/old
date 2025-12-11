import type { CommandPayload, RunResult } from "../core/protocol.js";
import type { RunnerContext } from "../core/context.js";

export const verb = "GET_CLICKABLE_ELEMENTS";

export async function execute(cmd: CommandPayload, ctx: RunnerContext): Promise<RunResult> {
  try {
    // Get all clickable elements on the page
    const elements = await ctx.page.evaluate(() => {
      const clickableSelectors = [
        'a[href]',
        'button',
        'input[type="submit"]',
        'input[type="button"]',
        'input[type="checkbox"]',
        'input[type="radio"]',
        'select',
        '[role="button"]',
        '[role="link"]',
        '[role="checkbox"]',
        '[role="radio"]',
        '[onclick]',
        '[ng-click]',
        '[data-click]'
      ];

      const results: any[] = [];
      const seen = new Set<Element>();

      clickableSelectors.forEach(selector => {
        document.querySelectorAll(selector).forEach((el: any) => {
          if (seen.has(el)) return;
          seen.add(el);

          if (el.offsetParent === null) return; // Skip invisible elements

          const rect = el.getBoundingClientRect();
          const text = el.textContent?.trim() || el.value || '';

          // Build a unique selector
          let uniqueSelector = '';
          if (el.id) {
            uniqueSelector = `#${el.id}`;
          } else if (el.className && typeof el.className === 'string') {
            uniqueSelector = `.${el.className.split(' ').join('.')}`;
          } else {
            uniqueSelector = `${el.tagName.toLowerCase()}`;
            if (text) {
              uniqueSelector += `:has-text("${text.substring(0, 20)}")`;
            }
          }

          results.push({
            selector: uniqueSelector,
            text: text.substring(0, 100),
            tagName: el.tagName.toLowerCase(),
            type: el.type || el.getAttribute('role') || 'clickable',
            href: el.href,
            boundingBox: {
              x: rect.x,
              y: rect.y,
              width: rect.width,
              height: rect.height
            },
            visible: true,
            enabled: !el.disabled
          });
        });
      });

      return results;
    });

    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "passed",
      store: {
        clickableElements: elements,
        count: elements.length
      }
    };
  } catch (error: any) {
    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "error",
      error: error.message || "Failed to get clickable elements"
    };
  }
}
