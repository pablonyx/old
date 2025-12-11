export async function handler(cmd, ctx) {
  const { key } = cmd;
  await ctx.page.keyboard.down(key);
  return { actionId: cmd.id ?? null, status: 'passed' };
}
