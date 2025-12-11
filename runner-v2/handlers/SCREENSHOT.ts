// AUTO-GENERATED stub – you can enhance later.
import type { CommandPayload, RunResult } from "../core/protocol.js";
import type { RunnerContext } from "../core/context.js";

export const verb = 'SCREENSHOT';

interface ScreenshotArgs {
  fullPage?: boolean;
  quality?: number;
}

export async function execute(cmd: CommandPayload, ctx: RunnerContext): Promise<RunResult> {
  const args = cmd.args as unknown as ScreenshotArgs;
  try {
    ctx.logger.info('Taking screenshot', { fullPage: args.fullPage ?? true });

    const screenshotBuffer = await ctx.page.screenshot({
      type: 'png',
      fullPage: args.fullPage ?? true
    });

    const base64Screenshot = `data:image/png;base64,${screenshotBuffer.toString('base64')}`;

    return {
      id: cmd.id,
      verb: cmd.verb,
      status: 'passed' as const,
      store: {
        screenshot: base64Screenshot,
        timestamp: new Date().toISOString()
      }
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    ctx.logger.error('SCREENSHOT failed', { error: errorMessage, args });

    return {
      id: cmd.id,
      verb: cmd.verb,
      status: 'error' as const,
      error: errorMessage
    };
  }
}
