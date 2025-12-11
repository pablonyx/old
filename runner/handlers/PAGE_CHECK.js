export const command = 'PAGE_CHECK';

function status(passed) {
  return passed ? 'passed' : 'failed';
}

export async function handler(cmd, ctx) {
  // Smart wait before checking page content
  await ctx.smartWait({ skipSmartWait: cmd.skipSmartWait });

  /* ---------- 1. validate upfront ---------- */
  const bad = (msg, context = {}) =>
    ctx.createErrorResponse(cmd, 'invalid_page_check_config', msg, context);

  if (!cmd.value) {
    return bad('value is required for page content checking', {
      suggestion: 'Specify the text content to search for on the page'
    });
  }

  if (typeof cmd.value !== 'string') {
    return bad('value must be a string', {
      providedType: typeof cmd.value,
      suggestion: 'Provide text content as a string'
    });
  }

  /* ---------- 2. prepare search parameters ---------- */
  let searchValue = cmd.value;
  let caseSensitive = cmd.caseSensitive === true; // Default to false for better UX
  let useRegex = cmd.useRegex || false;
  let searchVisibleOnly = cmd.searchVisibleOnly !== false; // Default to true for better UX

  // Handle variable substitution
  searchValue = searchValue.replace(/\{\{(\w+)\}\}/g, (_, k) => ctx.vars[k] ?? '');

  ctx.log('info', 'Checking page content assertion', {
    searchValue,
    caseSensitive,
    useRegex,
    searchVisibleOnly,
    pageUrl: ctx.page.url()
  });

  /* ---------- 3. get page content ---------- */
  let pageContent;
  let searchContext = {};

  try {
    if (searchVisibleOnly) {
      // Get visible text content for better user experience
      pageContent = await ctx.page.evaluate(() => {
        // Get visible text from body, excluding script/style tags
        const walker = document.createTreeWalker(
          document.body || document.documentElement,
          NodeFilter.SHOW_TEXT,
          {
            acceptNode: function(node) {
              const parent = node.parentElement;
              if (!parent) return NodeFilter.FILTER_REJECT;

              // Skip script, style, and hidden elements
              const tagName = parent.tagName.toLowerCase();
              if (['script', 'style', 'noscript'].includes(tagName)) {
                return NodeFilter.FILTER_REJECT;
              }

              // Check if element is visible
              const style = window.getComputedStyle(parent);
              if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
                return NodeFilter.FILTER_REJECT;
              }

              return NodeFilter.FILTER_ACCEPT;
            }
          }
        );

        let text = '';
        let node;
        while (node = walker.nextNode()) {
          text += node.textContent + ' ';
        }
        return text.trim();
      });
      searchContext.searchMode = 'visible text only';
    } else {
      // Get full HTML content
      pageContent = await ctx.page.content();
      searchContext.searchMode = 'full HTML content';
    }

    searchContext.contentLength = pageContent.length;
    searchContext.contentPreview = pageContent.substring(0, 200) + (pageContent.length > 200 ? '...' : '');

  } catch (err) {
    ctx.log('error', 'Failed to get page content', {
      error: err.message,
      pageUrl: ctx.page.url()
    });

    return ctx.createErrorResponse(cmd, 'page_content_error',
      `Failed to retrieve page content: ${err.message}`, {
        pageUrl: ctx.page.url(),
        searchValue,
        suggestion: 'Check if the page has loaded properly and is accessible'
      });
  }

  /* ---------- 4. perform content search ---------- */
  let passed = false;
  let actual, expected;
  let matchDetails = {};

  try {
    if (useRegex) {
      // Regular expression matching
      expected = `pattern: ${searchValue}`;
      const flags = caseSensitive ? 'g' : 'gi';

      try {
        const regex = new RegExp(searchValue, flags);
        const matches = pageContent.match(regex);
        passed = matches && matches.length > 0;
        actual = passed ? `${matches.length} match(es) found` : 'no matches found';
        matchDetails.matchCount = matches ? matches.length : 0;
        matchDetails.matches = matches ? matches.slice(0, 5) : []; // First 5 matches
      } catch (regexErr) {
        return bad('Invalid regular expression pattern', {
          pattern: searchValue,
          error: regexErr.message,
          suggestion: 'Check the regex syntax and escape special characters if needed'
        });
      }
    } else {
      // Simple text containment check
      expected = searchValue;
      const searchIn = caseSensitive ? pageContent : pageContent.toLowerCase();
      const searchFor = caseSensitive ? searchValue : searchValue.toLowerCase();

      passed = searchIn.includes(searchFor);
      actual = passed ? `text found in page content` : 'text not found in page content';

      if (passed) {
        // Find approximate position for context
        const index = searchIn.indexOf(searchFor);
        if (index !== -1) {
          const contextStart = Math.max(0, index - 50);
          const contextEnd = Math.min(pageContent.length, index + searchFor.length + 50);
          matchDetails.context = pageContent.substring(contextStart, contextEnd);
          matchDetails.position = index;
        }
      }
    }

    // Additional search context
    searchContext.caseSensitive = caseSensitive;
    searchContext.useRegex = useRegex;
    searchContext.searchVisibleOnly = searchVisibleOnly;

    const resultObj = {
      id: cmd.id,
      actionId: cmd.id,
      status: status(passed),
      assertionResult: {
        type: 'PAGE_CONTENT',
        passed,
        expected,
        actual,
        searchValue,
        pageUrl: ctx.page.url(),
        searchContext,
        matchDetails
      }
    };

    if (passed) {
      ctx.log('info', 'Page content assertion passed', {
        searchValue,
        expected,
        actual,
        matchDetails
      });
    } else {
      ctx.log('warn', 'Page content assertion failed', {
        searchValue,
        expected,
        actual,
        searchContext,
        pageUrl: ctx.page.url()
      });

      resultObj.error = `Page content assertion failed: ${expected} not found`;
      resultObj.errorDetails = {
        type: 'assertion_failure',
        assertionType: 'PAGE_CONTENT',
        expected,
        actual,
        searchValue,
        pageUrl: ctx.page.url(),
        searchContext,
        suggestion: getPageCheckFailureSuggestion(searchValue, caseSensitive, useRegex, searchVisibleOnly, pageContent)
      };
    }

    return resultObj;

  } catch (err) {
    const errorContext = {
      searchValue,
      pageUrl: ctx.page.url(),
      caseSensitive,
      useRegex,
      searchVisibleOnly,
      contentLength: pageContent ? pageContent.length : 0,
      errorType: err.name || 'Unknown',
      suggestion: 'Check if the search parameters are valid and the page content is accessible'
    };

    ctx.log('error', 'Page content assertion error', {
      searchValue,
      error: err.message,
      stack: err.stack,
      pageUrl: ctx.page.url(),
      searchContext
    });

    return ctx.createErrorResponse(cmd, 'page_assertion_error', err.message, errorContext);
  }
}

function getPageCheckFailureSuggestion(searchValue, caseSensitive, useRegex, searchVisibleOnly, pageContent) {
  const suggestions = [];

  if (!caseSensitive && !useRegex) {
    suggestions.push('Try enabling case-sensitive search if the text case matters');
  }

  if (searchVisibleOnly) {
    suggestions.push('Try searching in full HTML content (disable searchVisibleOnly) if the text might be in hidden elements');
  } else {
    suggestions.push('Try searching only visible text (enable searchVisibleOnly) if the text should be visible to users');
  }

  if (!useRegex && searchValue.length > 50) {
    suggestions.push('For long text searches, consider using regex patterns for more flexible matching');
  }

  if (pageContent && pageContent.length < 100) {
    suggestions.push('The page content appears to be very short - check if the page has loaded completely');
  }

  suggestions.push('Verify the page URL is correct and the content has loaded before running the assertion');
  suggestions.push('Check browser dev tools to see the actual page content');

  return suggestions.length > 0 ? suggestions.join('. ') : 'Check if the search value exists on the page';
}
