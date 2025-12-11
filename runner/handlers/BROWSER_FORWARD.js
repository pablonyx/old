export const command = 'BROWSER_FORWARD';
export async function handler(cmd, ctx) {
  try {
    await ctx.page.goForward({ waitUntil:'domcontentloaded', timeout:cmd.timeout??10_000 });
    return { id:cmd.id, actionId:cmd.id, status:'passed' };
  } catch(e) {
    ctx.log('error','FORWARD failed',e);
    return { id:cmd.id, actionId:cmd.id, status:'error', error:e.message };
  }
}
