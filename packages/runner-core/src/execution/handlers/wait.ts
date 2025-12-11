import { PageContext } from '../../browser/PageContext';
import { StepResult, StepResultBuilder } from '../StepResult';

export const command = 'WAIT';

export async function handler(cmd: any, ctx: PageContext): Promise<StepResult> {
  try {
    // Wait for selector
    if (cmd.selector) {
      const resolvedSelector = ctx.resolveTemplate(cmd.selector);
      await ctx.waitForSelector(resolvedSelector, {
        timeout: cmd.timeout || 30000,
        state: cmd.state || 'visible',
      });

      return StepResultBuilder.success(cmd.id, {
        waitedFor: 'selector',
        selector: resolvedSelector,
      });
    }

    // Wait for URL
    if (cmd.url) {
      const targetUrl = ctx.resolveTemplate(cmd.url);
      await ctx.page.waitForURL(targetUrl, {
        timeout: cmd.timeout || 30000,
      });

      return StepResultBuilder.success(cmd.id, {
        waitedFor: 'url',
        url: targetUrl,
      });
    }

    // Wait for time
    if (cmd.duration || cmd.time) {
      const ms = cmd.duration || cmd.time;
      await new Promise(resolve => setTimeout(resolve, ms));

      return StepResultBuilder.success(cmd.id, {
        waitedFor: 'time',
        duration: ms,
      });
    }

    // Wait for load state
    if (cmd.loadState) {
      await ctx.page.waitForLoadState(cmd.loadState, {
        timeout: cmd.timeout || 30000,
      });

      return StepResultBuilder.success(cmd.id, {
        waitedFor: 'loadState',
        loadState: cmd.loadState,
      });
    }

    return StepResultBuilder.error(
      cmd.id,
      'invalid_wait',
      'No valid wait condition specified (selector, url, duration, or loadState)'
    );
  } catch (err) {
    const error = err as Error;
    return StepResultBuilder.error(
      cmd.id,
      'wait_failed',
      error.message,
      {
        waitType: cmd.selector ? 'selector' : cmd.url ? 'url' : 'unknown',
        timeout: cmd.timeout || 30000,
      }
    );
  }
}
