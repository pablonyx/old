export const command = 'WAIT_FOR_URL';

/**
 * Create a URL matcher function based on pattern and matcher type
 */
function createMatcher(pattern, matcherType, matchOptions = {}) {
  const caseInsensitive = matchOptions.caseInsensitive ?? false;
  const flags = caseInsensitive ? 'i' : '';

  if (matcherType === 'REGEX') {
    return {
      test: (url) => new RegExp(pattern, flags).test(url),
      description: `regex pattern: ${pattern}${caseInsensitive ? ' (case-insensitive)' : ''}`
    };
  } else {
    // GLOB pattern (default)
    const regexPattern = '^' + pattern.replace(/\*/g, '.*') + '$';
    return {
      test: (url) => new RegExp(regexPattern, flags).test(url),
      description: `glob pattern: ${pattern}${caseInsensitive ? ' (case-insensitive)' : ''}`
    };
  }
}

/**
 * Wait for URL match using navigation events for efficiency
 */
function waitForUrlMatch(page, matcher, timeout) {
  return new Promise((resolve, reject) => {
    let timeoutId;
    let navigationListener;

    const cleanup = () => {
      if (timeoutId) clearTimeout(timeoutId);
      if (navigationListener) page.off('framenavigated', navigationListener);
    };

    // Check initial URL
    if (matcher.test(page.url())) {
      cleanup();
      resolve(page.url());
      return;
    }

    // Set up navigation listener
    navigationListener = (frame) => {
      if (frame === page.mainFrame()) {
        if (matcher.test(frame.url())) {
          cleanup();
          resolve(frame.url());
        }
      }
    };

    page.on('framenavigated', navigationListener);

    // Set timeout
    timeoutId = setTimeout(() => {
      cleanup();
      reject(new Error('timeout'));
    }, timeout);
  });
}

/**
 * Generate helpful suggestion based on pattern matching failure
 */
function getMatchingSuggestion(pattern, currentUrl, matcherType) {
  if (matcherType === 'REGEX') {
    return `Check your regex pattern. Current URL: ${currentUrl}. Try testing your regex at regex101.com`;
  } else {
    // GLOB suggestions
    if (pattern.includes('*')) {
      return `GLOB pattern uses * as wildcard. Current URL: ${currentUrl}. Example: "*/dashboard/*" matches any URL containing "/dashboard/"`;
    } else {
      return `GLOB pattern requires exact match. Current URL: ${currentUrl}. Use "*" for wildcards or consider REGEX matcher for partial matches`;
    }
  }
}

export async function handler(cmd, ctx) {
  ctx.log('info', 'Starting WAIT_FOR_URL command', { 
    pattern: cmd.pattern, 
    matcherType: cmd.matcherType || 'GLOB',
    timeout: cmd.timeout ?? 10_000
  });

  // 1. Variable substitution (like NAVIGATE handler)
  const resolvedPattern = cmd.pattern.replace(/\{\{(\w+)\}\}/g, (_, k) => {
    const value = ctx.vars[k];
    if (value === undefined) {
      ctx.log('warn', `Variable not found: ${k}`, { availableVars: Object.keys(ctx.vars) });
      return '';
    }
    return value;
  });

  ctx.log('debug', 'Variable substitution completed', { 
    original: cmd.pattern, 
    resolved: resolvedPattern 
  });

  // 2. Create enhanced matcher
  const matcherType = cmd.matcherType || 'GLOB';
  const matchOptions = {
    caseInsensitive: cmd.caseInsensitive ?? false,
    ...cmd.matchOptions
  };
  
  const matcher = createMatcher(resolvedPattern, matcherType, matchOptions);
  const timeout = cmd.timeout ?? 10_000;

  ctx.log('debug', 'URL matcher created', { 
    pattern: resolvedPattern,
    matcherType,
    description: matcher.description,
    currentUrl: ctx.page.url()
  });

  try {
    // 3. Use navigation event listening for efficiency
    const matchedUrl = await waitForUrlMatch(ctx.page, matcher, timeout);
    
    ctx.log('info', `URL matched successfully`, {
      pattern: resolvedPattern,
      matchedUrl,
      matcherType
    });

    return {
      id: cmd.id,
      actionId: cmd.id,
      status: 'passed',
      matchedUrl,
      pattern: resolvedPattern,
      matcherType
    };

  } catch (err) {
    // 4. Consistent error response with enhanced context
    const currentUrl = ctx.page.url();
    const suggestion = getMatchingSuggestion(resolvedPattern, currentUrl, matcherType);
    
    ctx.log('warn', 'WAIT_FOR_URL timeout', {
      pattern: resolvedPattern,
      currentUrl,
      matcherType,
      timeout
    });

    return ctx.createErrorResponse(cmd, 'url_match_timeout',
      `URL did not match ${matcher.description} within ${timeout}ms`, {
        pattern: resolvedPattern,
        originalPattern: cmd.pattern,
        currentUrl,
        matcherType,
        timeout,
        suggestion,
        variables: ctx.vars,
        caseInsensitive: matchOptions.caseInsensitive,
        examples: {
          glob: "Examples: '/dashboard', '/users/*', '*/profile'",
          regex: "Examples: '/user/\\d+', '.*\\.pdf$', '^https://.*'"
        }
      });
  }
}