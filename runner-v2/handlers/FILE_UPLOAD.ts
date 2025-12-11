import type { CommandPayload, RunResult } from "../core/protocol.js";
import type { RunnerContext } from "../core/context.js";
import { join } from "path";
import { existsSync } from "fs";
import type { ElementHandle } from "playwright";

export const verb = "FILE_UPLOAD";

interface FileUploadArgs {
  targetDescription?: string;
  selector?: string;
  files: string | string[];
  timeout?: number;
}

export async function execute(cmd: CommandPayload, ctx: RunnerContext): Promise<RunResult> {
  const args = cmd.args as unknown as FileUploadArgs;

  try {
    // Get selector using description or provided selector
    let selector: string;
    if (args.selector) {
      selector = ctx.interpolateString(args.selector, {});
    } else if (args.targetDescription) {
      selector = await ctx.locateElement(args.targetDescription);
    } else {
      throw new Error("Either selector or targetDescription is required");
    }

    // Find the initial element (could be button, label, or input)
    const element = await ctx.page.$(selector);
    if (!element) {
      throw new Error(`Element not found: ${selector}`);
    }

    // Try to resolve to the actual file input
    let fileInput = await resolveFileInput(element, ctx);

    if (!fileInput) {
      // If we couldn't find a file input, try clicking the element to trigger a file picker
      ctx.logger.info("No file input found directly, attempting to trigger file picker by clicking element");

      // First, look for common patterns of hidden file inputs near buttons
      // Many frameworks place the hidden input near the button that triggers it

      // Look for file inputs with common IDs
      const commonFileInputIds = ['import-file', 'file-upload', 'file-input', 'upload-input'];
      for (const id of commonFileInputIds) {
        const input = await ctx.page.$(`#${id}`);
        if (input) {
          const isFileInput = await input.evaluate((el: Element) => {
            return el.tagName.toLowerCase() === 'input' && (el as HTMLInputElement).type === 'file';
          });
          if (isFileInput) {
            ctx.logger.debug(`Found file input with common ID: #${id}`);
            fileInput = input;
            break;
          }
        }
      }

      // If still not found, try to find ANY file input on the page
      // This handles cases where the file input might not be near the button
      if (!fileInput) {
        ctx.logger.debug("Searching for any file input on the page");
        fileInput = await findVisibleFileInput(ctx);
      }

      // IMPORTANT: We do NOT click the button if we found a hidden file input
      // Clicking would open a native file dialog that we can't interact with
      // Instead, we'll set the files directly on the input element

      if (!fileInput) {
        throw new Error("Could not find or trigger a file input element. The element might use a custom file upload implementation.");
      }
    }

    // Verify we have a valid file input
    const elementInfo = await fileInput.evaluate((el: Element) => {
      const tagName = el.tagName.toLowerCase();
      const type = (el as HTMLInputElement).type;
      const multiple = (el as HTMLInputElement).multiple;
      const accept = (el as HTMLInputElement).accept;

      return { tagName, type, multiple, accept };
    });

    if (elementInfo.tagName !== "input" || elementInfo.type !== "file") {
      throw new Error(`Element is not a file input: ${elementInfo.tagName}[type=${elementInfo.type}]`);
    }

    // Convert files to array
    const filePaths = Array.isArray(args.files) ? args.files : [args.files];

    // Validate multiple files
    if (filePaths.length > 1 && !elementInfo.multiple) {
      throw new Error("Multiple files provided but input doesn't accept multiple files");
    }

    // Resolve file paths (support both absolute and relative to /test-files)
    const resolvedPaths = filePaths.map(file => {
      if (file.startsWith("/")) {
        return file; // Absolute path
      } else if (process.env['FILES_DIR']) {
        return join(process.env['FILES_DIR'], file);
      } else {
        return join("/test-files", file); // Default test files directory
      }
    });

    // Validate that files exist
    const missingFiles = resolvedPaths.filter(path => !existsSync(path));
    if (missingFiles.length > 0) {
      throw new Error(`Files not found: ${missingFiles.join(", ")}. Make sure files are properly provisioned in the container.`);
    }

    // Set files on the input
    // This works even for hidden file inputs and bypasses the native file picker dialog
    // The browser will fire all necessary events (change, input) as if a user selected the files
    await fileInput.setInputFiles(resolvedPaths);

    // Wait for any change events to process
    await ctx.page.waitForTimeout(100);
    await ctx.waitDomSettle();

    // Get the uploaded file names
    const uploadedFiles = await fileInput.evaluate((el: HTMLInputElement) => {
      return Array.from(el.files || []).map(file => ({
        name: file.name,
        size: file.size,
        type: file.type,
      }));
    });

    // Cache the selector for future use
    const cacheKey = args.targetDescription
      ? await ctx.elementCache.set(`${ctx.page.url()}:${args.targetDescription}`, selector, {
          tagName: "input",
          isVisible: true,
        })
      : undefined;

    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "passed",
      cacheKey,
      store: {
        uploadedFiles,
        fileCount: uploadedFiles.length,
      },
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    ctx.logger.error("FILE_UPLOAD failed", { error: errorMessage, args });

    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "error",
      error: errorMessage,
    };
  }
}

/**
 * Attempts to resolve an element to its associated file input
 */
async function resolveFileInput(
  element: ElementHandle,
  ctx: RunnerContext
): Promise<ElementHandle | null> {
  // 1. Check if the element itself is a file input
  const isFileInput = await element.evaluate((el: Element) => {
    const tagName = el.tagName.toLowerCase();
    const type = (el as HTMLInputElement).type;
    return tagName === "input" && type === "file";
  });

  if (isFileInput) {
    return element;
  }

  // 2. Look for a file input inside the element
  const innerFileInput = await element.$("input[type=file]");
  if (innerFileInput) {
    ctx.logger.debug("Found file input inside element");
    return innerFileInput;
  }

  // 3. Check if element is a label with 'for' attribute
  const forId = await element.evaluate((el: Element) => {
    if (el.tagName.toLowerCase() === "label") {
      return el.getAttribute("for");
    }
    return null;
  });

  if (forId) {
    const linkedInput = await ctx.page.$(`#${CSS.escape(forId)}`);
    if (linkedInput) {
      const isFileInput = await linkedInput.evaluate((el: Element) => {
        const tagName = el.tagName.toLowerCase();
        const type = (el as HTMLInputElement).type;
        return tagName === "input" && type === "file";
      });

      if (isFileInput) {
        ctx.logger.debug("Found file input via label 'for' attribute");
        return linkedInput;
      }
    }
  }

  // 4. Check if element is inside a label that contains a file input
  const parentLabelElement = await element.evaluateHandle((el: Element) => {
    return el.closest("label");
  });

  // Check if we found a parent label (will be null if not found)
  const hasParentLabel = await parentLabelElement.evaluate((el) => el !== null);

  if (hasParentLabel) {
    // Convert JSHandle to ElementHandle for querying
    const labelElement = parentLabelElement.asElement();
    if (labelElement) {
      const labelFileInput = await labelElement.$("input[type=file]");
      if (labelFileInput) {
        ctx.logger.debug("Found file input in parent label");
        await parentLabelElement.dispose(); // Clean up JSHandle
        return labelFileInput;
      }
    }
  }

  await parentLabelElement.dispose(); // Clean up JSHandle

  return null;
}

/**
 * Attempts to find a file input on the page
 * (useful after clicking a button that might trigger a hidden file input)
 */
async function findVisibleFileInput(ctx: RunnerContext): Promise<ElementHandle | null> {
  const fileInputs = await ctx.page.$$("input[type=file]");

  // First try to find a visible file input
  for (const input of fileInputs) {
    const isVisible = await input.isVisible();
    if (isVisible) {
      ctx.logger.debug("Found visible file input");
      return input;
    }
  }

  // If no visible inputs found, look for any file input (including hidden ones)
  // This handles the common pattern where buttons trigger hidden file inputs via JavaScript
  if (fileInputs.length > 0) {
    ctx.logger.debug(`Found ${fileInputs.length} hidden file input(s), using the first one`);
    const firstInput = fileInputs[0];
    return firstInput || null;
  }

  return null;
}
