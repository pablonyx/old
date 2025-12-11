export const DEFAULT_STEP_TITLES = new Set([
  // Basic default titles
  'Click element',
  'Type text',
  'Navigate to URL',
  'JavaScript assertion',
  'Upload files',
  'Check element',
  'Wait for URL',
  'Verify page',
  'New step',
  'Untitled step',

  // From stepTypeConfig labels
  'JS Assert',
  'AI Assert',
  'Natural Language',
  'Check Element',
  'Upload Files',
  'Wait for URL',

  // Default titles from migrate.ts getDefaultTitle function
  'Type "text" in field',
  'Navigate to page',
  'Check element exists',
  'Verify: condition',
  'JS: ',
  'Wait for URL: ',
  'Upload 0 file(s) to input',
  'Describe what to do',

  // Common variations
  'Go to example.com',
  'Go to localhost',
  'Navigate to https://example.com',

  // Action suffixes from getDefaultTitle
  'CLICK action',
  'TYPE action',
  'NAVIGATE action',
  'ELEMENT_CHECK action',
  'AI_ASSERTION action',
  'JS_ASSERT action',
  'WAIT_FOR_URL action',
  'FILE_UPLOAD action',
  'PENDING action',
  'PAGE_CHECK action',

  // Dynamic patterns from Studio.tsx handleAddStep
  'New click step',
  'New type step',
  'New navigate step',
  'New element_check step',
  'New ai_assertion step',
  'New js_assert step',
  'New wait_for_url step',
  'New file_upload step',
  'New page_check step',
]);

// Function to check if a title is a default title
export function isDefaultTitle(title: string | undefined): boolean {
  if (!title) return true;

  // Check exact matches
  if (DEFAULT_STEP_TITLES.has(title)) return true;

  // Check dynamic patterns
  const lowerTitle = title.toLowerCase();
  if (lowerTitle.startsWith('new ') && lowerTitle.endsWith(' step')) return true;
  if (lowerTitle.endsWith(' action')) return true;

  // Check truncated patterns (from getDefaultTitle)
  if (title.includes('...')) {
    // These are likely auto-generated with truncation
    const patterns = [
      /^Type ".+" in .+$/,
      /^Check .+ text: ".+"$/,
      /^Check .+ .+=".*"$/,
      /^Verify: .+$/,
      /^JS: .+$/,
      /^Wait for URL: .+$/,
      /^Go to .+$/,
      /^Navigate to .+$/,
    ];
    return patterns.some(pattern => pattern.test(title));
  }

  return false;
}
