export const command = 'GET_PAGE_TEXT';

export async function handler(cmd, ctx) {
  try {
    const {
      includeHeadings = true,
      includeLinks = true,
      includeAltText = false,
      maxLength = 0,
      selector,
      storeAs
    } = cmd;

    // Extract text content from the page
    const pageText = await ctx.evaluate(({
      includeHeadings,
      includeLinks,
      includeAltText,
      maxLength,
      selector
    }) => {
      // Helper to get visible text from an element
      const isVisible = (el) => {
        const style = window.getComputedStyle(el);
        return style.display !== 'none' &&
               style.visibility !== 'hidden' &&
               style.opacity !== '0' &&
               el.offsetParent !== null;
      };

      // Helper to clean text
      const cleanText = (text) => {
        return text.replace(/\s+/g, ' ').trim();
      };

      // Get the root element to extract from
      const root = selector
        ? document.querySelector(selector)
        : document.body;

      if (!root) {
        throw new Error(`Selector "${selector}" not found`);
      }

      const textParts = [];
      const structuredContent = {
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
              const tagName = node.tagName.toLowerCase();
              if (tagName === 'script' || tagName === 'style' || tagName === 'noscript') {
                return NodeFilter.FILTER_REJECT;
              }
              // Skip invisible elements
              if (!isVisible(node)) {
                return NodeFilter.FILTER_REJECT;
              }
            }
            return NodeFilter.FILTER_ACCEPT;
          }
        }
      );

      let currentLength = 0;
      let node;

      while ((node = walker.nextNode()) && (maxLength === 0 || currentLength < maxLength)) {
        if (node.nodeType === Node.TEXT_NODE) {
          const text = cleanText(node.textContent || '');
          if (text) {
            textParts.push(text);
            currentLength += text.length;
          }
        } else if (node.nodeType === Node.ELEMENT_NODE) {
          const element = node;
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
            const href = element.href;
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
            const alt = element.alt;
            const src = element.src;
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

    ctx.log('info', 'Page text extracted', {
      textLength: pageText.rawText.length,
      headingsCount: pageText.headings.length,
      paragraphsCount: pageText.paragraphs.length,
      linksCount: pageText.links.length,
      imagesCount: pageText.images.length
    });

    // Build the result
    const result = {
      id: cmd.id,
      actionId: cmd.id,
      status: 'passed',
      store: {
        pageText: pageText
      }
    };

    // If storeAs is provided, also store in that variable
    if (storeAs) {
      result.store[storeAs] = pageText.rawText;
    }

    return result;
  } catch (error) {
    ctx.log('error', 'Failed to extract page text', error.message);
    return {
      id: cmd.id,
      actionId: cmd.id,
      status: 'error',
      error: error.message || 'Failed to extract page text'
    };
  }
}
