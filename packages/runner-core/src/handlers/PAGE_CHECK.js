export const command = 'PAGE_CHECK';

export async function handler(cmd, ctx) {
  try {
    const html = await ctx.page.content();
    const hay = cmd.caseSensitive ? html : html.toLowerCase();
    const needle = cmd.caseSensitive ? cmd.value : cmd.value.toLowerCase();
    const passed = hay.includes(needle);
    return { id:cmd.id, actionId:cmd.id, status: passed?'passed':'failed',
             error: passed?undefined:`"${cmd.value}" not found` };
  } catch(e) {
    return { id:cmd.id, actionId:cmd.id, status:'error', error:e.message };
  }
}
