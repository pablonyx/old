import type { CommandPayload, RunResult } from "../core/protocol.js";
import type { RunnerContext } from "../core/context.js";

export const verb = "COPY";

interface CopyArgs {
  targetDescription?: string;
  selector?: string;
  copyMethod?: "element" | "selection" | "all";
  storeAs?: string;
  timeout?: number;
}

export async function execute(cmd: CommandPayload, ctx: RunnerContext): Promise<RunResult> {
  const args = cmd.args as unknown as CopyArgs;

  try {
    // Get selector
    let selector: string;
    if (args.selector) {
      selector = ctx.interpolateString(args.selector, {});
    } else if (args.targetDescription) {
      selector = await ctx.locateElement(args.targetDescription);
    } else {
      throw new Error("Either selector or targetDescription is required");
    }

    // Find the element
    const element = await ctx.page.$(selector);
    if (!element) {
      throw new Error(`Element not found: ${selector}`);
    }

    const copyMethod = args.copyMethod || "element";
    let content: string = "";

    switch (copyMethod) {
      case "element": {
        // Get text content from specific element
        const textContent = await element.textContent();
        content = textContent || "";

        // Select and copy element content
        await element.evaluate((el) => {
          const range = document.createRange();
          range.selectNodeContents(el);

          const selection = window.getSelection();
          if (selection) {
            selection.removeAllRanges();
            selection.addRange(range);
            document.execCommand('copy');
            selection.removeAllRanges();
          }
        });
        break;
      }

      case "selection": {
        // Copy current selection
        content = await ctx.page.evaluate(() => {
          const selection = window.getSelection();
          const selectedText = selection ? selection.toString() : "";

          // Copy the current selection
          if (selectedText) {
            document.execCommand('copy');
          }

          return selectedText;
        });
        break;
      }

      case "all": {
        // Copy all page content
        content = await ctx.page.evaluate(() => {
          // Select all content
          document.execCommand('selectAll');
          const selection = window.getSelection();
          const allText = selection ? selection.toString() : "";

          // Copy all
          document.execCommand('copy');

          // Clear selection
          if (selection) {
            selection.removeAllRanges();
          }

          return allText;
        });
        break;
      }
    }

    // Store the content in a variable if requested
    if (args.storeAs) {
      if (!/^[A-Z][A-Z0-9_]*$/.test(args.storeAs)) {
        throw new Error("storeAs must be uppercase with underscores (e.g., MY_VARIABLE)");
      }
      ctx.store.set(args.storeAs, content);

      // Send variable update event to frontend
      if ((ctx as any).ws && (ctx as any).ws.readyState === 1) { // WebSocket.OPEN
        const variableUpdate = {
          event: 'variable_update',
          data: {
            name: args.storeAs,
            value: content,
            type: 'string',
            source: 'copy',
            timestamp: Date.now(),
            reserved: false
          }
        };
        (ctx as any).ws.send(JSON.stringify(variableUpdate));
        ctx.logger.debug("Sent variable update to frontend", { variable: args.storeAs });
      }
    }

    // Also store the content for reference
    const clipboardContent = {
      text: content,
      source: copyMethod === "element" ? selector : copyMethod,
      method: copyMethod,
    };

    // Cache the selector if using targetDescription
    const cacheKey = args.targetDescription
      ? await (async () => {
          const tagName = await element.evaluate((el) => el.tagName.toLowerCase());
          const isVisible = await element.isVisible();
          return ctx.elementCache.set(`${ctx.page.url()}:${args.targetDescription}`, selector, {
            tagName,
            isVisible,
          });
        })()
      : undefined;

    ctx.logger.info("Content copied to clipboard", {
      method: copyMethod,
      contentLength: content.length,
      storedAs: args.storeAs,
    });

    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "passed",
      cacheKey,
      store: {
        clipboardContent,
        copiedLength: content.length,
        ...(args.storeAs ? { variables: { [args.storeAs]: content } } : {}),
      },
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    ctx.logger.error("COPY failed", { error: errorMessage, args });

    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "error",
      error: errorMessage,
    };
  }
}
