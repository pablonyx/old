export const command = 'NAVIGATE';
export async function handler(cmd, ctx) {
  console.log("NAVIGATE")
  let url = "google.com"
  try {
    console.log(cmd.url)
    url = cmd.url.replace(/\{\{(\w+)\}\}/g, (_,k)=>ctx.vars[k]||'');
  } catch (err) {
    console.log(err)
  }
  console.log(url)
  try {
    const t0 = Date.now();
    console.log("NAVIGATING")
    await ctx.page.goto(url, { waitUntil: 'domcontentloaded', timeout: cmd.timeout ?? 30_000 });
    ctx.log('info', `Navigated to ${url} in ${Date.now()-t0} ms`);
    console.log("NAVIGATED")
    return { id: cmd.id, actionId: cmd.id, status:'passed' };
  } catch (err) {
    ctx.log('error','NAVIGATE failed',err);
    console.log(err)
    return { id: cmd.id, actionId: cmd.id, status:'error', error:err.message };
  }
}
