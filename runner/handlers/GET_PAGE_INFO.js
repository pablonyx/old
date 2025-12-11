export const command = 'GET_PAGE_INFO';

export async function handler(cmd, ctx) {
  try {
    ctx.log('info', 'Getting page information');

    // Get current page info
    const url = ctx.page.url();
    const title = await ctx.page.title();
    const viewport = ctx.page.viewport();

    // Get DOM snapshot (optional, could be large)
    let domSnapshot = null;
    if (cmd.includeDom) {
      domSnapshot = await ctx.page.content();
    }

    // Send response via steps channel
    ctx.wsSend(JSON.stringify({
      event: 'page_info',
      url,
      title,
      viewport,
      domSnapshot,
      timestamp: new Date().toISOString()
    }));

    return {
      id: cmd.id,
      actionId: cmd.id,
      status: 'passed',
      data: { url, title, viewport }
    };
  } catch (err) {
    ctx.log('error', 'GET_PAGE_INFO failed', err);
    return {
      id: cmd.id,
      actionId: cmd.id,
      status: 'error',
      error: err.message
    };
  }
}
