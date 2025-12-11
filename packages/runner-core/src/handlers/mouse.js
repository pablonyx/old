// handlers/mouse.js
export async function handler(cmd, ctx) {
    const { x, y, button = 'left', state } = cmd;

    await ctx.page.mouse.move(x, y);

    if (state === 'down')        await ctx.page.mouse.down({ button });
    else if (state === 'up')     await ctx.page.mouse.up({ button });

    return { actionId: cmd.id ?? null, status: 'passed' };
  }
