export const command = 'SCREENSHOT';

export async function handler(cmd, ctx) {
  try {
    ctx.log('info', 'Taking screenshot', {
      fullPage: cmd.fullPage || false,
      selector: cmd.selector || null,
      hasClip: !!cmd.clip
    });

    const options = {
      type: cmd.format || 'png',
      quality: cmd.quality || undefined, // Only applies to jpeg
      fullPage: cmd.fullPage || false,
      omitBackground: cmd.omitBackground || false,
      encoding: 'base64' // Always return base64 for easy transport
    };

    let screenshot;

    if (cmd.selector) {
      // Screenshot a specific element
      ctx.log('info', `Taking screenshot of element: ${cmd.selector}`);

      try {
        await ctx.page.waitForSelector(cmd.selector, { timeout: 5000 });
        const element = await ctx.page.$(cmd.selector);

        if (!element) {
          return ctx.createErrorResponse(cmd, 'element_not_found',
            `Element not found: ${cmd.selector}`);
        }

        screenshot = await element.screenshot(options);
        ctx.log('info', 'Element screenshot captured successfully');
      } catch (e) {
        return ctx.createErrorResponse(cmd, 'selector_error',
          `Failed to capture element screenshot: ${e.message}`, {
            selector: cmd.selector
          });
      }
    } else if (cmd.clip) {
      // Screenshot a specific region
      ctx.log('info', 'Taking screenshot of clipped region', cmd.clip);

      options.clip = {
        x: cmd.clip.x || 0,
        y: cmd.clip.y || 0,
        width: cmd.clip.width,
        height: cmd.clip.height
      };

      if (!options.clip.width || !options.clip.height) {
        return ctx.createErrorResponse(cmd, 'invalid_clip',
          'Clip region must specify width and height');
      }

      screenshot = await ctx.page.screenshot(options);
      ctx.log('info', 'Clipped screenshot captured successfully');
    } else {
      // Regular page screenshot
      screenshot = await ctx.page.screenshot(options);
      ctx.log('info', `Page screenshot captured successfully (fullPage: ${options.fullPage})`);
    }

    // Calculate size info
    const sizeInBytes = Buffer.from(screenshot, 'base64').length;
    const sizeInKB = Math.round(sizeInBytes / 1024);

    // Send screenshot event via WebSocket
    ctx.wsSend(JSON.stringify({
      event: 'screenshot_captured',
      format: options.type,
      fullPage: options.fullPage,
      sizeInBytes,
      sizeInKB,
      timestamp: new Date().toISOString()
    }));

    // Format the base64 screenshot with data URL prefix
    const dataUrl = `data:image/${options.type};base64,${screenshot}`;

    return {
      id: cmd.id,
      actionId: cmd.id,
      status: 'passed',
      screenshot: dataUrl, // Include at top level for test_generator.py
      data: {
        screenshot: dataUrl, // base64 encoded image with data URL prefix
        format: options.type,
        fullPage: options.fullPage,
        sizeInBytes,
        sizeInKB,
        selector: cmd.selector || null,
        clip: cmd.clip || null,
        timestamp: new Date().toISOString()
      }
    };
  } catch (err) {
    ctx.log('error', 'SCREENSHOT failed', err);
    return ctx.createErrorResponse(cmd, 'screenshot_error',
      `Failed to capture screenshot: ${err.message}`, {
        format: cmd.format || 'png',
        fullPage: cmd.fullPage || false,
        selector: cmd.selector || null,
        hasClip: !!cmd.clip
      });
  }
}
