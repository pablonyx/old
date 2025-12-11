/**
 * Migration utilities for transitioning from description to title-based architecture
 */

import type { StepDraft } from '@/generated';

// Step payload type that matches StepDraft payload structure
type StepPayload = { [key: string]: unknown };

export function migrateStepPayload(payload: StepPayload): StepPayload {
  const migrated = { ...payload };
  const title = migrated.title as string | undefined;
  const description = migrated.description as string | undefined;
  const type = migrated.type as string | undefined;

  // Ensure title exists - it's now a proper field in all Action types
  if (!title) {
    // Try to use description if available
    if (description) {
      migrated.title = description;
    } else {
      // Generate a default title based on step content
      migrated.title = getDefaultTitle(type || '', migrated);
    }
  }

  return migrated;
}

export function migrateStepDraft(draft: StepDraft): StepDraft {
  return {
    ...draft,
    payload: migrateStepPayload(draft.payload)
  };
}

export function migrateStepDrafts(drafts: StepDraft[]): StepDraft[] {
  return drafts.map(migrateStepDraft);
}

/**
 * Generate a default title based on step type and payload
 */
export function getDefaultTitle(type: string, payload: StepPayload): string {
  const targetDescription = payload.targetDescription as string | undefined;

  switch (type) {
    case 'CLICK':
      return targetDescription ? `Click ${targetDescription}` : 'Click element';

    case 'TYPE':
      const text = (payload.value as string | undefined) || 'text';
      const truncatedText = text.length > 30 ? text.substring(0, 27) + '...' : text;
      const target = targetDescription || 'field';
      return `Type "${truncatedText}" in ${target}`;

    case 'NAVIGATE':
      const url = (payload.url as string | undefined) || 'page';
      try {
        const parsed = new URL(url);
        return `Go to ${parsed.hostname}`;
      } catch {
        return `Navigate to ${url}`;
      }

    case 'ELEMENT_CHECK':
      const elementTarget = targetDescription || 'element';
      const assertionType = (payload.assertionType as string | undefined) || 'EXISTS';

      if (assertionType === 'ELEMENT_TEXT') {
        const expected = (payload.expectedValue as string | undefined) || '';
        const truncated = expected.length > 20 ? expected.substring(0, 17) + '...' : expected;
        return `Check ${elementTarget} text: "${truncated}"`;
      } else if (assertionType === 'ELEMENT_ATTRIBUTE') {
        const attr = (payload.attributeName as string | undefined) || 'attribute';
        const expected = (payload.expectedValue as string | undefined) || '';
        const truncated = expected.length > 15 ? expected.substring(0, 12) + '...' : expected;
        return `Check ${elementTarget} ${attr}="${truncated}"`;
      } else if (assertionType === 'ELEMENT_STATE') {
        const state = (payload.elementState as string | undefined) || 'visible';
        return `Check ${elementTarget} is ${state}`;
      }
      return `Check ${elementTarget} exists`;

    case 'AI_ASSERTION':
      const assertion = (payload.assertion as string | undefined) || 'condition';
      const truncatedAssertion = assertion.length > 50 ? assertion.substring(0, 47) + '...' : assertion;
      return `Verify: ${truncatedAssertion}`;

    case 'JS_ASSERT':
      const code = (payload.code as string | undefined) || '';
      const truncatedCode = code.length > 30 ? code.substring(0, 27) + '...' : code;
      return `JS: ${truncatedCode}`;

    case 'WAIT_FOR_URL':
      const pattern = (payload.pattern as string | undefined) || '';
      const truncatedPattern = pattern.length > 30 ? pattern.substring(0, 27) + '...' : pattern;
      return `Wait for URL: ${truncatedPattern}`;

    case 'FILE_UPLOAD':
      const files = (payload.files as unknown[] | undefined) || [];
      const fileCount = Array.isArray(files) ? files.length : 0;
      const uploadTarget = targetDescription || 'input';
      return `Upload ${fileCount} file(s) to ${uploadTarget}`;

    case 'PENDING':
      return 'Describe what to do';

    default:
      return `${type} action`;
  }
}

/**
 * Check if a payload has all required fields for its type
 */
export function isValidPayload(type: string, payload: StepPayload): boolean {
  // All step types now require a title field
  if (!payload.title) return false;

  switch (type) {
    case 'CLICK':
      return !!payload.targetDescription;
    case 'TYPE':
      return !!payload.targetDescription && payload.value !== undefined;
    case 'NAVIGATE':
      return !!payload.url;
    case 'ELEMENT_CHECK':
      return !!payload.targetDescription && !!payload.assertionType;
    case 'AI_ASSERTION':
      return !!payload.assertion;
    case 'JS_ASSERT':
      return !!payload.code;
    case 'WAIT_FOR_URL':
      return !!payload.pattern;
    case 'FILE_UPLOAD':
      return !!payload.targetDescription;
    case 'PAGE_CHECK':
      return !!payload.value;
    default:
      return true;
  }
}

// Re-export StepPayload type for external use
export type { StepPayload };
