import type { CommandPayload, RunResult } from "../core/protocol.js";
import type { RunnerContext } from "../core/context.js";

export const verb = "MOUSEMOVE";

export async function execute(cmd: CommandPayload, ctx: RunnerContext): Promise<RunResult> {
  const { x, y } = cmd.args;

  try {
    // Validate coordinates
    if (typeof x !== 'number' || typeof y !== 'number') {
      throw new Error('Invalid coordinates: x and y must be numbers');
    }

    // Move mouse to the specified coordinates
    await ctx.page.mouse.move(x, y);

    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "passed",
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);

    ctx.logger.error("Mouse move failed", {
      id: cmd.id,
      error: errorMessage,
      x,
      y,
    });

    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "error",
      error: errorMessage,
    };
  }
}
