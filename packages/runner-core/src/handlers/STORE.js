export const command = 'STORE';

export async function handler(cmd, ctx) {
  try {
    let val;
    switch (cmd.source) {
      case 'URL':  val = ctx.page.url(); break;
      case 'INNER_TEXT':
        val = await ctx.page.$eval(cmd.selector, el => el.innerText); break;
      case 'ATTRIBUTE':
        val = await ctx.page.$eval(cmd.selector,
                (el,attr)=>el.getAttribute(attr), cmd.attributeName); break;
    }
    ctx.vars[cmd.variable] = val;
    return { id:cmd.id, actionId:cmd.id, status:'passed', store:{[cmd.variable]:val}};
  } catch(e) {
    return { id:cmd.id, actionId:cmd.id, status:'error', error:e.message };
  }
}
