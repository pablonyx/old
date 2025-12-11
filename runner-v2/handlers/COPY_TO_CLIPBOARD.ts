import type { CommandPayload, RunResult } from "../core/protocol.js";
import type { RunnerContext } from "../core/context.js";

export const verb = "COPY_TO_CLIPBOARD";

interface CopyToClipboardArgs {
  inputMethod?: "text" | "variable" | "template";
  text?: string;
  fromVariable?: string;
  template?: string;
  timeout?: number;
}

export async function execute(cmd: CommandPayload, ctx: RunnerContext): Promise<RunResult> {
  const args = cmd.args as unknown as CopyToClipboardArgs;

  try {
    const inputMethod = args.inputMethod || "text";
    let text: string;

    switch (inputMethod) {
      case "text":
        if (!args.text) {
          throw new Error("text is required when inputMethod is 'text'");
        }
        // Interpolate variables in text
        text = ctx.interpolateString(args.text, {});
        break;

      case "variable":
        if (!args.fromVariable) {
          throw new Error("fromVariable is required when inputMethod is 'variable'");
        }
        // Get value from variable
        text = ctx.interpolateString(`{{${args.fromVariable}}}`, {});
        if (text === `{{${args.fromVariable}}}`) {
          throw new Error(`Variable ${args.fromVariable} not found or has no value`);
        }
        break;

      case "template":
        if (!args.template) {
          throw new Error("template is required when inputMethod is 'template'");
        }
        // Interpolate template (supports ${var} syntax as per spec)
        text = args.template.replace(/\$\{([A-Z_][A-Z0-9_]*)\}/g, (match, varName) => {
          const value = ctx.interpolateString(`{{${varName}}}`, {});
          return value === `{{${varName}}}` ? match : value;
        });
        break;

      default:
        throw new Error(`Invalid inputMethod: ${inputMethod}`);
    }

    // Method 1: Try using the Clipboard API (requires secure context)
    const copiedViaAPI = await ctx.page.evaluate(async (textToCopy) => {
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(textToCopy);
          return true;
        }
      } catch (error) {
        console.warn('Clipboard API failed:', error);
      }
      return false;
    }, text);

    if (!copiedViaAPI) {
      // Method 2: Fallback to document.execCommand
      await ctx.page.evaluate((textToCopy) => {
        // Create a temporary textarea element
        const textarea = document.createElement('textarea') as HTMLTextAreaElement;
        textarea.value = textToCopy;
        textarea.style.position = 'fixed';
        textarea.style.left = '-9999px';
        textarea.style.top = '-9999px';
        document.body.appendChild(textarea);

        try {
          // Select and copy the text
          textarea.select();
          textarea.setSelectionRange(0, textarea.value.length);

          const success = document.execCommand('copy');
          if (!success) {
            throw new Error('execCommand copy failed');
          }
        } finally {
          // Clean up
          document.body.removeChild(textarea);
        }
      }, text);
    }

    // Store clipboard content for reference
    const clipboardContent = {
      text,
      method: copiedViaAPI ? 'clipboard-api' : 'exec-command',
      timestamp: new Date().toISOString(),
    };

    ctx.logger.info("Text copied to clipboard", {
      inputMethod,
      textLength: text.length,
      copyMethod: clipboardContent.method,
    });

    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "passed",
      store: {
        clipboardContent,
        copiedLength: text.length,
        inputMethod,
      },
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    ctx.logger.error("COPY_TO_CLIPBOARD failed", { error: errorMessage, args });

    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "error",
      error: errorMessage,
    };
  }
}
