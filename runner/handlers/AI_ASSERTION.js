export const command = 'AI_ASSERTION';

export async function handler(cmd, ctx) {


  try {
    console.log('Fetching page content...');
    const html = await ctx.page.content();
    console.log('Page content fetched, length:', html.length);

    let screenshot;

    // Enhanced screenshot capture for multimodal

    console.log('Capturing screenshot for multimodal assertion...');

    // Optional: Highlight specific element before screenshot
    if (cmd.highlightSelector) {
      console.log('Highlighting element:', cmd.highlightSelector);
      try {
        await ctx.page.evaluate((selector) => {
          const element = document.querySelector(selector);
          if (element) {
            element.style.outline = '3px solid #ff0000';
            element.style.outlineOffset = '2px';
            element.style.zIndex = '9999';
            // Store original values to restore later
            element.setAttribute('data-original-outline', element.style.outline || '');
            element.setAttribute('data-original-outline-offset', element.style.outlineOffset || '');
            element.setAttribute('data-original-z-index', element.style.zIndex || '');
          }
        }, cmd.highlightSelector);

        // Small delay to ensure highlight is rendered
        await new Promise(resolve => setTimeout(resolve, 100));
      } catch (highlightError) {
        console.warn('Failed to highlight element:', highlightError.message);
      }
    }

    // Capture high-quality screenshot
    screenshot = await ctx.page.screenshot({
      encoding: 'base64',
      fullPage: false,  // Just viewport for performance and relevance
      type: 'png',      // PNG for better quality than JPEG
      captureBeyondViewport: false,
      optimizeForSpeed: false  // Prioritize quality over speed
    });

    // Remove highlight if it was added
    if (cmd.highlightSelector) {
      try {
        await ctx.page.evaluate((selector) => {
          const element = document.querySelector(selector);
          if (element) {
            // Restore original values
            const originalOutline = element.getAttribute('data-original-outline');
            const originalOutlineOffset = element.getAttribute('data-original-outline-offset');
            const originalZIndex = element.getAttribute('data-original-z-index');

            element.style.outline = originalOutline || '';
            element.style.outlineOffset = originalOutlineOffset || '';
            element.style.zIndex = originalZIndex || '';

            // Clean up data attributes
            element.removeAttribute('data-original-outline');
            element.removeAttribute('data-original-outline-offset');
            element.removeAttribute('data-original-z-index');
          }
        }, cmd.highlightSelector);
      } catch (cleanupError) {
        console.warn('Failed to clean up highlight:', cleanupError.message);
      }
    }

    console.log('Screenshot captured for multimodal assertion, size:', screenshot.length);

    // Interpolate variables in assertion
    let assertion;
    try {
      assertion = ctx.interpolateString(cmd.assertion);
    } catch (err) {
      console.error('Failed to interpolate assertion variables:', err);
      return ctx.createErrorResponse(cmd, 'assertion_template_error',
        `Failed to process assertion template: ${err.message}`);
    }

    console.log('Preparing AI assertion request with assertion:', assertion);
    const resp = await ctx.backend.aiAssert({
      html,
      screenshot,
      assertion: assertion,
      viewport: cmd.viewport,
      highlightSelector: cmd.highlightSelector
    });

    console.log('AI assertion response received:', JSON.stringify(resp, null, 2));

    // Store screenshot for debugging if assertion failed and we have one
    if (!resp.passed && screenshot) {
      try {
        await ctx.recording.captureScreenshot(`${cmd.id}-assertion-fail`, 'error');
        console.log('Stored failure screenshot for debugging');
      } catch (screenshotError) {
        console.warn('Failed to store failure screenshot:', screenshotError.message);
      }
    }

    const result = {
      id: cmd.id,
      actionId: cmd.id,
      status: resp.passed ? 'passed' : 'failed',
      error: resp.passed ? undefined : 'ai_assertion_failed',
      details: {
        reasoning: resp.reasoningPath,
        hasScreenshot: !!screenshot,
        assertionText: cmd.assertion
      }
    };

    console.log('Returning result:', JSON.stringify(result, null, 2));
    return result;

  } catch (e) {
    console.error('Error in AI_ASSERTION handler:', e);
    console.error('Error stack:', e.stack);

    // Capture error screenshot for debugging
    try {
      await ctx.captureErrorScreenshot(cmd, e);
    } catch (screenshotError) {
      console.warn('Failed to capture error screenshot:', screenshotError.message);
    }

    console.log('Returning error result for command ID:', cmd.id);
    return {
      id: cmd.id,
      actionId: cmd.id,
      status: 'error',
      error: e.message,
      details: {
        errorType: 'handler_error',
      }
    };
  }
}
