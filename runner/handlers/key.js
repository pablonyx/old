export async function handler(cmd, ctx) {
  const { key, state } = cmd;

  if (state === 'down') await ctx.page.keyboard.down(key);
  else if (state === 'up') await ctx.page.keyboard.up(key);
  else if (state === 'press') await ctx.page.keyboard.press(key);

  return { actionId: cmd.id ?? null, status: 'passed' };
}
