export async function handler(cmd, ctx) {
  const { key } = cmd;
  console.log('[keyup handler] Start', { key, timestamp: new Date().toISOString() });
  const startTime = Date.now();
  await ctx.page.keyboard.up(key);
  const endTime = Date.now();
  console.log('[keyup handler] Complete', { key, duration: endTime - startTime, timestamp: new Date().toISOString() });
  return { actionId: cmd.id ?? null, status: 'passed' };
}
