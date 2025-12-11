export async function handler(cmd, ctx) {
    const { x, y } = cmd;
    await ctx.page.mouse.move(x, y);
    return { actionId: cmd.id ?? null, status: 'passed' };
  }
