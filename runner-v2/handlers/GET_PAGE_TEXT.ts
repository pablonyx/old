import type { CommandPayload, RunResult } from "../core/protocol.js";
import type { RunnerContext } from "../core/context.js";

export const verb = "GET_PAGE_TEXT";

export async function execute(cmd: CommandPayload, ctx: RunnerContext): Promise<RunResult> {
  try {
    const {
      includeHeadings = true,
      includeLinks = true,
      includeAltText = false,
      maxLength = 0,
      selector,
      storeAs
    } = cmd.args as any;

    // Extract text content from the page
    const pageText = await ctx.page.evaluate(({
      includeHeadings,
      includeLinks,
      includeAltText,
      maxLength,
      selector
    }) => {
      // Helper to get visible text from an element
      const isVisible = (el: Element): boolean => {
        const style = window.getComputedStyle(el);
        return style.display !== 'none' &&
               style.visibility !== 'hidden' &&
               style.opacity !== '0' &&
               (el as HTMLElement).offsetParent !== null;
      };

      // Helper to clean text
      const cleanText = (text: string): string => {
        return text.replace(/\s+/g, ' ').trim();
      };

      // Get the root element to extract from
      const root = selector
        ? document.querySelector(selector)
        : document.body;

      if (!root) {
        throw new Error(`Selector "${selector}" not found`);
      }

      const textParts: string[] = [];
      const structuredContent: any = {
        headings: [],
        paragraphs: [],
        links: [],
        images: [],
        rawText: ''
      };

      // Walk through the DOM tree
      const walker = document.createTreeWalker(
        root,
        NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
        {
          acceptNode: (node) => {
            // Skip script and style elements
            if (node.nodeType === Node.ELEMENT_NODE) {
              const tagName = (node as Element).tagName.toLowerCase();
              if (tagName === 'script' || tagName === 'style' || tagName === 'noscript') {
                return NodeFilter.FILTER_REJECT;
              }
              // Skip invisible elements
              if (!isVisible(node as Element)) {
                return NodeFilter.FILTER_REJECT;
              }
            }
            return NodeFilter.FILTER_ACCEPT;
          }
        }
      );

      let currentLength = 0;
      let node: Node | null;

      while ((node = walker.nextNode()) && (maxLength === 0 || currentLength < maxLength)) {
        if (node.nodeType === Node.TEXT_NODE) {
          const text = cleanText(node.textContent || '');
          if (text) {
            textParts.push(text);
            currentLength += text.length;
          }
        } else if (node.nodeType === Node.ELEMENT_NODE) {
          const element = node as Element;
          const tagName = element.tagName.toLowerCase();

          // Extract headings with structure
          if (includeHeadings && /^h[1-6]$/.test(tagName)) {
            const headingText = cleanText(element.textContent || '');
            if (headingText) {
              structuredContent.headings.push({
                level: parseInt(tagName.charAt(1), 10),
                text: headingText
              });
            }
          }

          // Extract paragraphs
          if (tagName === 'p') {
            const paragraphText = cleanText(element.textContent || '');
            if (paragraphText) {
              structuredContent.paragraphs.push(paragraphText);
            }
          }

          // Extract links
          if (includeLinks && tagName === 'a') {
            const href = (element as HTMLAnchorElement).href;
            const linkText = cleanText(element.textContent || '');
            if (linkText && href) {
              structuredContent.links.push({
                text: linkText,
                href: href
              });
            }
          }

          // Extract image alt text
          if (includeAltText && tagName === 'img') {
            const alt = (element as any).alt;
            const src = (element as any).src;
            if (alt) {
              structuredContent.images.push({
                alt: alt,
                src: src
              });
            }
          }
        }

        // Check if we've reached the max length
        if (maxLength > 0 && currentLength >= maxLength) {
          break;
        }
      }

      // Combine all text parts
      structuredContent.rawText = textParts.join(' ');
      if (maxLength > 0 && structuredContent.rawText.length > maxLength) {
        structuredContent.rawText = structuredContent.rawText.substring(0, maxLength) + '...';
      }

      return structuredContent;
    }, {
      includeHeadings,
      includeLinks,
      includeAltText,
      maxLength,
      selector
    });

    // Store the result if a variable name is provided
    const result: any = {
      id: cmd.id,
      verb: cmd.verb,
      status: "passed",
      store: {
        pageText: pageText
      }
    };

    // If storeAs is provided, also store in that variable
    if (storeAs) {
      result.store[storeAs] = pageText.rawText;
    }

    return result;
  } catch (error: any) {
    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "error",
      error: error.message || "Failed to extract page text"
    };
  }
}
