export async function handler(cmd, ctx) {
  const { key } = cmd;
  await ctx.page.keyboard.up(key);
  return { actionId: cmd.id ?? null, status: 'passed' };
}
