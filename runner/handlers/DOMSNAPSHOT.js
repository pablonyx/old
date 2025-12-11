/**
 * DOMSNAPSHOT  – capture an enriched HTML dump + viewport size
 *
 * Payload expected from Studio / CLI
 *   { id: "...", type: "domSnapshot" }
 *
 * Response sent back by runSession (wrapped in event:'command_status')
 *   {
 *     id, actionId, status:'passed',
 *     snapshot: { html, viewport, rawCdp }
 *   }
 */
export const command = 'domSnapshot';               // <= DSL verb (runSession upper-cases)

export async function handler(cmd, ctx) {
  const { page, log } = ctx;

  // 1. Make sure we have a CDP session (ctx.cdp is injected by buildContext)
  const cdp = ctx.cdp ?? await page.target().createCDPSession();

  log('snapshot', 'Capturing DOM snapshot');
  const { root } = await cdp.send('DOMSnapshot.captureSnapshot', { computedStyles: [] });

  // 2. Grab useful viewport info
  const viewport = await page.evaluate(() => ({
    width:  window.innerWidth,
    height: window.innerHeight
  }));

  // 3. Walk the DOM once on the browser side and add bbox + metadata
  const html = await page.evaluate(() => {
    function enrich(node) {
      // Skip text nodes and comments
      if (node.nodeType !== 1) return;

      try {
        const rect = node.getBoundingClientRect();
        // Add bbox even for zero-sized elements (they might still be clickable)
        if (rect) {
          node.setAttribute('data-bbox', `${rect.left},${rect.top},${rect.width},${rect.height}`);

          // visible / enabled / editable flags
          const style = window.getComputedStyle(node);
          node.setAttribute('data-states', JSON.stringify({
            visible: rect.width > 0 && rect.height > 0 &&
                     style.visibility !== 'hidden' && style.display !== 'none',
            enabled: !node.disabled,
            editable: /^(input|textarea|select)$/i.test(node.tagName) && !node.readOnly
          }));
        }
      } catch (e) {
        // Skip elements that throw errors
        console.warn('Error enriching element:', e);
      }

      // Process children
      if (node.children) {
        for (const child of node.children) {
          enrich(child);
        }
      }
    }
    enrich(document.documentElement);
    return document.documentElement.outerHTML;
  });

  log('snapshot', `DOM snapshot captured – ${html.length} chars`);

  return {
    id:        cmd.id,
    actionId:  cmd.id,
    status:    'passed',
    snapshot:  { html, viewport, rawCdp: root }     // ctx.runSession will forward this
  };
}
