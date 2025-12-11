export async function handler(cmd, ctx) {
  const { key } = cmd;
  console.log('[keydown handler] Start', { key, timestamp: new Date().toISOString() });
  const startTime = Date.now();
  await ctx.page.keyboard.down(key);
  const endTime = Date.now();
  console.log('[keydown handler] Complete', { key, duration: endTime - startTime, timestamp: new Date().toISOString() });
  return {
    actionId: cmd.id ?? null,
    status: 'passed',
    timing: {
      startTime,
      endTime,
      duration: endTime - startTime
    }
  };
}
