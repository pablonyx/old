/**
 * Step Title Generation Utilities
 *
 * Provides clean, human-readable titles for test steps based on their type and configuration.
 * Used primarily in the StepCard component to display meaningful titles when custom titles aren't provided.
 */

import { isDefaultTitle } from '../constants';

// ===== HELPER FUNCTIONS =====

/**
 * Truncate text to a maximum length with ellipsis
 */
const truncate = (text: string, maxLength: number = 30): string => {
  if (!text || text.length <= maxLength) return text;
  return text.substring(0, maxLength - 3) + '...';
};

/**
 * Format URLs for display (shows hostname, handles localhost with ports)
 */
const formatUrl = (url: string): string => {
  if (!url) return 'URL';

  try {
    const parsed = new URL(url);

    // Special handling for localhost to show port
    if (parsed.hostname === 'localhost' && parsed.port && parsed.port !== '80' && parsed.port !== '443') {
      return `localhost:${parsed.port}`;
    }

    return parsed.hostname;
  } catch {
    // If not a valid URL, just truncate it
    return truncate(url, 40);
  }
};

/**
 * Format element descriptions (removes quotes, truncates)
 */
const formatElement = (description?: string): string => {
  if (!description) return 'element';

  // Remove surrounding quotes if present
  const cleaned = description.replace(/^["']|["']$/g, '');
  return truncate(cleaned, 25);
};

/**
 * Format file names or file count for upload steps
 */
const formatFiles = (files: any[]): string => {
  if (!files || files.length === 0) return 'file';

  if (files.length === 1) {
    const fileName = typeof files[0] === 'string' ? files[0] : files[0]?.name || 'file';
    return `"${truncate(fileName, 15)}"`;
  }

  return `${files.length} files`;
};

/**
 * Format duration for wait steps
 */
const formatDuration = (milliseconds: number): string => {
  if (milliseconds >= 1000) {
    const seconds = milliseconds / 1000;
    return seconds % 1 === 0 ? `${seconds}s` : `${seconds.toFixed(1)}s`;
  }
  return `${milliseconds}ms`;
};

// ===== MAIN FUNCTION =====

/**
 * Generate a clean, descriptive title for a step based on its type and configuration
 *
 * @param type - The step type (e.g., 'CLICK', 'TYPE', 'NAVIGATE')
 * @param payload - The step's payload/configuration
 * @returns A human-readable title for the step
 */
export function getStepDisplayTitle(type: string, payload: any): string {
  // First check if there's a custom title that's not a default
  if (payload.title && !isDefaultTitle(payload.title)) {
    return payload.title;
  }

  // Generate title based on step type
  switch (type) {
    // ===== INTERACTION STEPS =====

    case 'CLICK': {
      // Check if it's a coordinate-based click
      if (payload.targetType === 'coordinates' &&
          typeof payload.x === 'number' &&
          typeof payload.y === 'number') {
        return `Click at (${payload.x}, ${payload.y})`;
      }

      const target = formatElement(payload.targetDescription);
      return target !== 'element' ? `Click "${target}"` : 'Click';
    }

    case 'TYPE': {
      const text = payload.value || payload.text || '';
      const target = formatElement(payload.targetDescription);

      // Handle different combinations of text and target
      if (!text && target === 'element') return 'Type text';
      if (!text) return `Type in "${target}"`;
      if (target === 'element') return `Type "${truncate(text, 20)}"`;

      return `Type "${truncate(text, 15)}" in "${target}"`;
    }

    case 'HOVER': {
      const target = formatElement(payload.targetDescription);
      return target !== 'element' ? `Hover over "${target}"` : 'Hover';
    }

    case 'SCROLL': {
      const direction = payload.direction || 'down';
      const target = formatElement(payload.targetDescription);

      if (target !== 'element') {
        return `Scroll ${direction} to "${target}"`;
      }
      return `Scroll ${direction}`;
    }

    // ===== NAVIGATION STEPS =====

    case 'NAVIGATE': {
      const url = payload.url;
      if (!url || url === 'https://example.com') return 'Navigate';
      return `Go to ${formatUrl(url)}`;
    }

    case 'BROWSER_BACK':
      return 'Go back';

    case 'BROWSER_FORWARD':
      return 'Go forward';

    case 'RELOAD':
      return 'Reload page';

    // ===== FORM STEPS =====

    case 'SELECT': {
      const target = formatElement(payload.targetDescription);
      const method = payload.selectionMethod || 'value';

      let selection = '';
      switch (method) {
        case 'value':
          selection = payload.optionValue || '';
          break;
        case 'text':
          selection = payload.optionText || '';
          break;
        case 'index':
          selection = `#${payload.optionIndex || 0}`;
          break;
      }

      if (!selection) return target !== 'element' ? `Select from "${target}"` : 'Select option';
      return `Select "${truncate(selection, 15)}"${target !== 'element' ? ` from "${target}"` : ''}`;
    }

    case 'FLEXIBLE_SELECT': {
      const target = formatElement(payload.targetDescription);
      const value = payload.value || '';

      if (!value) return `Select from "${target}"`;
      return `Select "${truncate(value, 15)}"${target !== 'element' ? ` from "${target}"` : ''}`;
    }

    case 'FILE_UPLOAD': {
      const files = payload.files || [];
      const target = formatElement(payload.targetDescription);
      const fileDesc = formatFiles(files);

      if (target !== 'element') {
        return `Upload ${fileDesc} to "${target}"`;
      }
      return `Upload ${fileDesc}`;
    }

    // ===== ASSERTION STEPS =====

    case 'ELEMENT_CHECK': {
      const target = formatElement(payload.targetDescription);
      const assertionType = payload.assertionType || 'EXISTS';

      switch (assertionType) {
        case 'EXISTS':
          return target !== 'element' ? `Check "${target}" exists` : 'Check element exists';

        case 'NOT_EXISTS':
          return target !== 'element' ? `Check "${target}" not exists` : 'Check element not exists';

        case 'ELEMENT_TEXT': {
          const expectedText = truncate(payload.expectedValue || '', 15);
          if (!expectedText) return `Check "${target}" text`;
          return `Check "${target}" = "${expectedText}"`;
        }

        case 'ELEMENT_ATTRIBUTE': {
          const attr = payload.attributeName || 'attribute';
          const expectedAttr = truncate(payload.expectedValue || '', 10);
          return `Check "${target}" ${attr}="${expectedAttr}"`;
        }

        case 'ELEMENT_STATE': {
          const state = payload.elementState || 'visible';
          return `Check "${target}" is ${state}`;
        }

        default:
          return `Check "${target}"`;
      }
    }

    case 'PAGE_CHECK': {
      const value = payload.value || '';
      if (!value) return 'Check page';
      return `Page contains "${truncate(value, 25)}"`;
    }

    case 'AI_ASSERTION': {
      const assertion = payload.assertion || '';
      if (!assertion) return 'AI assertion';
      return `Assert: ${truncate(assertion, 40)}`;
    }

    case 'JS_ASSERT': {
      const code = payload.code || '';
      if (!code) return 'JS assertion';

      // Try to extract a meaningful first line
      const firstLine = code.split('\n')[0].trim();
      return `JS: ${truncate(firstLine, 25)}`;
    }

    // ===== WAIT STEPS =====

    case 'WAIT': {
      const duration = payload.duration;
      const useAi = payload.useAi;
      const condition = payload.condition;

      if (useAi && condition) {
        return `Wait until: ${truncate(condition, 30)}`;
      }
      if (duration) {
        return `Wait ${formatDuration(duration)}`;
      }
      return 'Wait';
    }

    case 'WAIT_FOR_URL': {
      const pattern = payload.pattern || '';
      if (!pattern) return 'Wait for URL';
      return `Wait for URL: ${truncate(pattern, 25)}`;
    }

    // ===== DATA STEPS =====

    case 'COPY': {
      const target = formatElement(payload.targetDescription);
      const storeAs = payload.storeAs;

      if (storeAs) {
        return `Copy "${target}" → ${storeAs}`;
      }
      return target !== 'element' ? `Copy "${target}"` : 'Copy';
    }

    case 'PASTE': {
      const target = formatElement(payload.targetDescription);
      const fromVariable = payload.fromVariable;

      if (fromVariable) {
        return `Paste ${fromVariable} → "${target}"`;
      }
      return target !== 'element' ? `Paste into "${target}"` : 'Paste';
    }

    case 'COPY_TO_CLIPBOARD': {
      const text = payload.text;
      const fromVariable = payload.fromVariable;

      if (fromVariable) return `Copy ${fromVariable} to clipboard`;
      if (text) return `Copy "${truncate(text, 20)}" to clipboard`;
      return 'Copy to clipboard';
    }

    case 'STORE': {
      const value = payload.value || '';
      const variable = payload.variable || '';

      if (variable && value) {
        return `Store "${truncate(value, 15)}" → ${variable}`;
      }
      if (variable) return `Store → ${variable}`;
      return 'Store value';
    }

    // ===== EMAIL STEPS =====

    case 'EMAIL_CREATE_INBOX': {
      const inboxName = payload.inboxName || payload.storeAs || '';
      return inboxName ? `Create inbox "${inboxName}"` : 'Create email inbox';
    }

    case 'WAIT_FOR_EMAIL': {
      const inbox = payload.inbox || '';
      const subject = payload.subject || '';

      if (subject) return `Wait for email: "${truncate(subject, 20)}"`;
      if (inbox) return `Wait for email in ${inbox}`;
      return 'Wait for email';
    }

    case 'EMAIL_EXTRACT': {
      const extractType = payload.extractType || 'code';
      const storeAs = payload.storeAs || '';

      let extractDesc = '';
      switch (extractType) {
        case 'code':
          extractDesc = 'code';
          break;
        case 'link':
          extractDesc = payload.linkText ? `link "${truncate(payload.linkText, 15)}"` : 'link';
          break;
        case 'pattern':
          extractDesc = payload.pattern ? `pattern "${truncate(payload.pattern, 15)}"` : 'pattern';
          break;
      }

      if (storeAs) {
        return `Extract ${extractDesc} → ${storeAs}`;
      }
      return `Extract ${extractDesc} from email`;
    }

    // ===== MODULE STEPS =====

    case 'STEP_MODULE': {
      const moduleSlug = payload.moduleSlug || '';
      const title = payload.title;

      if (title && !isDefaultTitle(title)) return title;
      if (moduleSlug) return `Run module: ${moduleSlug}`;
      return 'Step module';
    }

    // ===== SPECIAL STEPS =====

    case 'PENDING':
      return payload.title || payload.description || 'New step...';

    // ===== FALLBACK =====

    default: {
      // For unknown types, try to make it readable
      const readableType = type.toLowerCase().replace(/_/g, ' ');
      return readableType.charAt(0).toUpperCase() + readableType.slice(1);
    }
  }
}

// ===== EXPORTS =====

// Re-export commonly used functions for convenience
export { isDefaultTitle } from '../constants';
