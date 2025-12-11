import { PageContext } from '../../browser/PageContext';
import { StepResult, StepResultBuilder } from '../StepResult';

export const command = 'HIGHLIGHT';

export async function handler(cmd: any, ctx: PageContext): Promise<StepResult> {
  const resolvedSelector = ctx.resolveTemplate(cmd.selector);

  try {
    // Find element
    const result = await ctx.elementFinder.findElement(
      resolvedSelector,
      cmd.cache,
      {
        timeout: 3000,
        log: ctx.log,
      }
    );

    if (!result.found || !result.element) {
      return StepResultBuilder.error(
        cmd.id,
        'element_not_found',
        `Element not found for highlighting: ${cmd.selector}`
      );
    }

    // Highlight element
    await ctx.evaluate(
      (el: any, color: string, duration: number) => {
        const originalStyle = el.style.cssText;
        el.style.outline = `3px solid ${color}`;
        el.style.outlineOffset = '2px';

        setTimeout(() => {
          el.style.cssText = originalStyle;
        }, duration);
      },
      result.element,
      cmd.color || '#ff0000',
      cmd.duration || 2000
    );

    const elementInfo = await ctx.elementFinder.getElementInfo(result.element);

    return StepResultBuilder.success(cmd.id, {
      highlighted: true,
      selector: result.selector,
      elementInfo,
      usedFallback: result.usedFallback,
    });
  } catch (err) {
    const error = err as Error;
    return StepResultBuilder.error(
      cmd.id,
      'highlight_failed',
      error.message
    );
  }
}
