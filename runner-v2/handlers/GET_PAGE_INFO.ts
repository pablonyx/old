import type { CommandPayload, RunResult } from "../core/protocol.js";
import type { RunnerContext } from "../core/context.js";

export const verb = "GET_PAGE_INFO";

export async function execute(cmd: CommandPayload, ctx: RunnerContext): Promise<RunResult> {
  try {
    // Get basic page info
    const title = await ctx.page.title();
    const url = ctx.page.url();

    // Get viewport dimensions
    const viewport = ctx.page.viewportSize() || { width: 1280, height: 720 };

    // Get DOM snapshot with elements
    const domSnapshot = await ctx.page.evaluate(() => {
      const elements = {
        inputs: [] as any[],
        buttons: [] as any[],
        links: [] as any[],
        forms: [] as any[]
      };

      // Collect input elements
      document.querySelectorAll('input, textarea, select').forEach((el: any) => {
        elements.inputs.push({
          type: el.type || 'text',
          name: el.name,
          id: el.id,
          placeholder: el.placeholder,
          value: el.value,
          visible: el.offsetParent !== null
        });
      });

      // Collect buttons
      document.querySelectorAll('button, input[type="submit"], input[type="button"]').forEach((el: any) => {
        elements.buttons.push({
          text: el.textContent?.trim() || el.value,
          type: el.type,
          id: el.id,
          visible: el.offsetParent !== null
        });
      });

      // Collect links
      document.querySelectorAll('a[href]').forEach((el: any) => {
        elements.links.push({
          text: el.textContent?.trim(),
          href: el.href,
          visible: el.offsetParent !== null
        });
      });

      // Count forms
      elements.forms = Array.from(document.querySelectorAll('form')).map((form: any) => ({
        id: form.id,
        action: form.action,
        method: form.method
      }));

      return elements;
    });

    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "passed",
      store: {
        url,
        title,
        viewport,
        domSnapshot
      }
    };
  } catch (error: any) {
    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "error",
      error: error.message || "Failed to get page info"
    };
  }
}
