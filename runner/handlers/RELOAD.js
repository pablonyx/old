export const command = 'RELOAD';

export async function handler(cmd, ctx) {
  try {
    const waitUntil = cmd.waitUntil || 'domcontentloaded';
    const timeout = cmd.timeout || 30000;
    const hardReload = cmd.hardReload || false;

    ctx.log('info', `Reloading page (hardReload: ${hardReload}, waitUntil: ${waitUntil}, timeout: ${timeout}ms)`);

    if (hardReload) {
      // For hard reload, we need to bypass cache
      // This is equivalent to Ctrl+Shift+R or Cmd+Shift+R
      const client = await ctx.page.target().createCDPSession();

      // Set cache disabled for this reload
      await client.send('Network.setCacheDisabled', { cacheDisabled: true });

      // Perform the reload
      await ctx.page.reload({
        waitUntil: waitUntil,
        timeout: timeout
      });

      // Re-enable cache after reload
      await client.send('Network.setCacheDisabled', { cacheDisabled: false });
    } else {
      // Normal reload
      await ctx.page.reload({
        waitUntil: waitUntil,
        timeout: timeout
      });
    }

    ctx.log('info', `Page reload completed successfully (hard reload: ${hardReload})`);

    return {
      id: cmd.id,
      actionId: cmd.id,
      status: 'passed'
    };
  } catch(e) {
    ctx.log('error', 'RELOAD failed', e);
    return ctx.createErrorResponse(cmd, 'reload_failed',
      `Failed to reload page: ${e.message}`, {
        hardReload: cmd.hardReload || false,
        waitUntil: cmd.waitUntil || 'domcontentloaded',
        timeout: cmd.timeout || 30000,
        actualError: e.message,
        suggestion: 'Try increasing the timeout or using a different waitUntil option (e.g., "networkidle0" for pages with many async requests)'
      });
  }
}
