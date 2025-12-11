import { PageContext } from '../../browser/PageContext';
import { StepResult, StepResultBuilder } from '../StepResult';

export const command = 'SCREENSHOT';

export async function handler(cmd: any, ctx: PageContext): Promise<StepResult> {
  try {
    const options: any = {
      fullPage: cmd.fullPage ?? false,
      type: cmd.format || 'png',
      quality: cmd.quality,
    };

    // If selector is provided, capture only that element
    if (cmd.selector) {
      const resolvedSelector = ctx.resolveTemplate(cmd.selector);
      const result = await ctx.elementFinder.findElement(resolvedSelector);

      if (!result.found || !result.element) {
        return StepResultBuilder.error(
          cmd.id,
          'element_not_found',
          `Element not found for screenshot: ${cmd.selector}`
        );
      }

      const screenshot = await result.element.screenshot(options);

      return StepResultBuilder.success(cmd.id, {
        screenshot: screenshot.toString('base64'),
        mimeType: `image/${options.type}`,
        selector: result.selector,
      });
    }

    // Full page or viewport screenshot
    const screenshot = await ctx.screenshot(options);

    return StepResultBuilder.success(cmd.id, {
      screenshot: screenshot.toString('base64'),
      mimeType: `image/${options.type}`,
      fullPage: options.fullPage,
    });
  } catch (err) {
    const error = err as Error;
    return StepResultBuilder.error(
      cmd.id,
      'screenshot_failed',
      error.message
    );
  }
}
