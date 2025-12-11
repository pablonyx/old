export const command = 'NAVIGATE';
export async function handler(cmd, ctx) {
  try {
    // Interpolate variables in the URL
    let url;
    try {
      url = ctx.interpolateString(cmd.url);
    } catch (err) {
      ctx.log('error', 'Failed to interpolate URL variables', { error: err.message, url: cmd.url });
      return ctx.createErrorResponse(cmd, 'url_template_error',
        `Failed to process URL template: ${err.message}`);
    }

    // Handle relative URLs by prepending the base URL
    if (url.startsWith('/') && ctx.baseUrl) {
      url = ctx.baseUrl + url;
    } else if (!url.includes('://') && ctx.baseUrl) {
      // Handle URLs without protocol (e.g., "example.com" or "path/to/page")
      url = ctx.baseUrl + '/' + url;
    }

    const t0 = Date.now();
    await ctx.page.goto(url, { waitUntil: 'domcontentloaded', timeout: cmd.timeout ?? 30_000 });
    ctx.log('info', `Navigated to ${url} in ${Date.now()-t0} ms`);

    // Report navigation status and URL to Redis
    const finalUrl = ctx.page.url();
    if (ctx.redis) {
      try {
        await ctx.redis.set(
          `session:${ctx.sessionId}:nav_status`,
          'complete',
          'EX',
          60 // 1 minute
        );
        await ctx.redis.set(
          `session:${ctx.sessionId}:current_url`,
          finalUrl,
          'EX',
          300 // 5 minutes
        );
      } catch (redisError) {
        ctx.log('warn', 'Failed to update Redis with navigation status', { error: redisError });
      }
    }

    return { id: cmd.id, actionId: cmd.id, status:'passed' };
  } catch (err) {
    ctx.log('error','NAVIGATE failed',err);
    return { id: cmd.id, actionId: cmd.id, status:'error', error:err.message };
  }
}
