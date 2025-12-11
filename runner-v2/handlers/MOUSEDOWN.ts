import type { CommandPayload, RunResult } from "../core/protocol.js";
import type { RunnerContext } from "../core/context.js";

export const verb = "MOUSEDOWN";

export async function execute(cmd: CommandPayload, ctx: RunnerContext): Promise<RunResult> {
  const startTime = Date.now();
  const { x, y, button = 'left' } = cmd.args;

  try {
    // Validate coordinates
    if (typeof x !== 'number' || typeof y !== 'number') {
      throw new Error('Invalid coordinates: x and y must be numbers');
    }

    // Move to the position first, then perform mouse down
    await ctx.page.mouse.move(x, y);
    await ctx.page.mouse.down({
      button: button as 'left' | 'right' | 'middle'
    });

    const result: RunResult = {
      id: cmd.id,
      verb: cmd.verb,
      status: "passed",
    };

    ctx.logger.info("Mouse down completed", {
      id: cmd.id,
      x,
      y,
      button,
      duration: Date.now() - startTime,
    });

    return result;
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);

    ctx.logger.error("Mouse down failed", {
      id: cmd.id,
      error: errorMessage,
      x,
      y,
      button,
    });

    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "error",
      error: errorMessage,
    };
  }
}
