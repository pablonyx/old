import * as cheerio from 'cheerio';

/** Google's public service – solid fallback, supports ?sz=… for Hi-DPI */
const googleFavicon = (domain: string, size = 64) =>
  `https://www.google.com/s2/favicons?domain=${domain}&sz=${size}`;

/**
 * Fetch title + favicon for any reachable URL.
 * Run **server-side** (e.g. an API route or getServerSideProps) to avoid CORS.
 */
export async function getSiteMetadata(
  url: string,
  opts: { headers?: Record<string, string>; timeoutMs?: number } = {}
): Promise<{ title: string; favicon: string }> {
  const target = new URL(url.startsWith('http') ? url : `https://${url}`);
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 6_000);

  try {
    const res = await fetch(target.href, { signal: ctrl.signal, headers: opts.headers });
    const html = await res.text();
    const $ = cheerio.load(html);

    // ── 1) title ────────────────────────────────────────────────
    const title =
      $('meta[property="og:title"]').attr('content') ||
      $('title').first().text().trim() ||
      target.hostname;

    // ── 2) favicon ──────────────────────────────────────────────
    // Look for the smallest icon that still looks good (<=64px)
    const links = $('link[rel~="icon"]');
    let ico: string | undefined;
    links.each((_, el) => {
      const href = $(el).attr('href');
      if (!href) return;
      const sizes = ($(el).attr('sizes') || '').split(/\s+/)[0]; // "32x32"
      const px = parseInt(sizes);                             // 32
      if (!ico || (px && px <= 64)) ico = href;                  // prefer smaller square
    });
    const favicon = ico
      ? new URL(ico, target).href                                // make absolute
      : googleFavicon(target.hostname);

    return { title, favicon };
  } catch {
    // network/CORS/etc. – graceful fallback
    return { title: target.hostname, favicon: googleFavicon(target.hostname) };
  } finally {
    clearTimeout(t);
  }
}
