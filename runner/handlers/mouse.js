// handlers/mouse.js
export async function handler(cmd, ctx) {
    const { x, y, button = 'left', state } = cmd;
    console.log('[mouse handler] Start', { state, x, y, button, timestamp: new Date().toISOString() });
    const startTime = Date.now();

    await ctx.page.mouse.move(x, y);

    if (state === 'down')        await ctx.page.mouse.down({ button });
    else if (state === 'up')     await ctx.page.mouse.up({ button });

    const endTime = Date.now();
    console.log('[mouse handler] Complete', { state, duration: endTime - startTime, timestamp: new Date().toISOString() });
    return { actionId: cmd.id ?? null, status: 'passed' };
  }
