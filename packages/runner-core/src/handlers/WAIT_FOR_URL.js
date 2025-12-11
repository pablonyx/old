export const command = 'WAIT_FOR_URL';

export async function handler(cmd, ctx) {
  const timeout = cmd.timeout ?? 10_000;
  const pattern = cmd.pattern;
  const matcher = cmd.matcherType === 'REGEX'
        ? url => new RegExp(pattern).test(url)
        : url => {
            const rx = new RegExp('^'+pattern.replace(/\*/g,'.*')+'$');
            return rx.test(url);
          };

  const t0 = Date.now();
  while (Date.now()-t0 < timeout) {
    if (matcher(ctx.page.url())) return { id:cmd.id, actionId:cmd.id, status:'passed' };
    await new Promise(r=>setTimeout(r,100));
  }
  ctx.log('warn','WAIT_FOR_URL timeout',{pattern});
  return { id:cmd.id, actionId:cmd.id, status:'failed',
           error:`URL did not match ${pattern} within ${timeout} ms` };
}
