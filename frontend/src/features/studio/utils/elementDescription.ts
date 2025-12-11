/**
 * Utilities for generating human-readable element descriptions from cache metadata
 */

interface ElementCache {
  selector: string;
  alternativeSelectors?: string[];
  tagName?: string;
  text?: string;
  attributes?: Record<string, string>;
  isVisible?: boolean;
  boundingBox?: any;
}

/**
 * Generate a human-readable description from element cache metadata
 */
export function generateElementDescription(cache: ElementCache | null): string {
  if (!cache) return '';

  const { tagName, text, attributes } = cache;

  // Priority 1: Use aria-label if available
  if (attributes?.['aria-label']) {
    return attributes['aria-label'];
  }

  // Priority 2: Use visible text content
  if (text && text.trim().length > 0) {
    const trimmedText = text.trim();
    // Limit length for readability
    if (trimmedText.length > 50) {
      return trimmedText.substring(0, 47) + '...';
    }
    return trimmedText;
  }

  // Priority 3: Use placeholder for inputs
  if (attributes?.placeholder) {
    return `${attributes.placeholder} field`;
  }

  // Priority 4: Use value for buttons/inputs
  if (attributes?.value && (tagName === 'button' || tagName === 'input')) {
    return attributes.value;
  }

  // Priority 5: Use title attribute
  if (attributes?.title) {
    return attributes.title;
  }

  // Priority 6: Use name attribute for form elements
  if (attributes?.name && isFormElement(tagName)) {
    return formatFieldName(attributes.name) + ' field';
  }

  // Priority 7: Use id if it's meaningful
  if (attributes?.id && !isGeneratedId(attributes.id)) {
    return formatFieldName(attributes.id);
  }

  // Priority 8: Generate from tag type
  return generateFromTagType(tagName, attributes);
}

/**
 * Check if element is a form element
 */
function isFormElement(tagName?: string): boolean {
  const formTags = ['input', 'select', 'textarea', 'button'];
  return formTags.includes(tagName?.toLowerCase() || '');
}

/**
 * Check if ID looks auto-generated (e.g., react-select-3-input)
 */
function isGeneratedId(id: string): boolean {
  // Common patterns for generated IDs
  const patterns = [
    /^[a-z]+-\d+$/,           // prefix-123
    /^[a-z]+-[a-z]+-\d+$/,   // prefix-suffix-123
    /^[a-f0-9]{8,}$/,         // hex strings
    /^__[a-z]+_\d+$/,         // __prefix_123
  ];

  return patterns.some(pattern => pattern.test(id.toLowerCase()));
}

/**
 * Format field names to be more readable
 */
function formatFieldName(name: string): string {
  // Convert camelCase to Title Case
  let formatted = name.replace(/([A-Z])/g, ' $1').trim();

  // Convert snake_case to Title Case
  formatted = formatted.replace(/_/g, ' ');

  // Convert kebab-case to Title Case
  formatted = formatted.replace(/-/g, ' ');

  // Capitalize first letter of each word
  formatted = formatted.replace(/\b\w/g, l => l.toUpperCase());

  return formatted;
}

/**
 * Generate description based on tag type and attributes
 */
function generateFromTagType(tagName?: string, attributes?: Record<string, string>): string {
  const tag = tagName?.toLowerCase() || 'element';
  const type = attributes?.type?.toLowerCase();

  switch (tag) {
    case 'button':
      return 'Button';

    case 'a':
      return 'Link';

    case 'input':
      switch (type) {
        case 'submit': return 'Submit button';
        case 'button': return 'Button';
        case 'checkbox': return 'Checkbox';
        case 'radio': return 'Radio button';
        case 'email': return 'Email field';
        case 'password': return 'Password field';
        case 'search': return 'Search field';
        case 'tel': return 'Phone field';
        case 'url': return 'URL field';
        case 'number': return 'Number field';
        case 'date': return 'Date field';
        case 'file': return 'File upload';
        default: return 'Input field';
      }

    case 'select':
      return 'Dropdown menu';

    case 'textarea':
      return 'Text area';

    case 'img':
      return attributes?.alt || 'Image';

    case 'video':
      return 'Video player';

    case 'audio':
      return 'Audio player';

    case 'form':
      return 'Form';

    case 'nav':
      return 'Navigation';

    case 'header':
      return 'Header';

    case 'footer':
      return 'Footer';

    case 'main':
      return 'Main content';

    case 'section':
      return 'Section';

    case 'article':
      return 'Article';

    case 'aside':
      return 'Sidebar';

    case 'dialog':
      return 'Dialog';

    case 'table':
      return 'Table';

    case 'ul':
    case 'ol':
      return 'List';

    case 'h1':
    case 'h2':
    case 'h3':
    case 'h4':
    case 'h5':
    case 'h6':
      return 'Heading';

    default:
      // For divs and spans with specific roles
      if (attributes?.role) {
        return formatFieldName(attributes.role);
      }
      return 'Element';
  }
}

/**
 * Extract element description from selector if it's human-readable
 */
export function extractDescriptionFromSelector(selector: string): string | null {
  if (!selector) return null;

  // Check if selector contains readable text (e.g., button:has-text("Submit"))
  const textMatch = selector.match(/:has-text\(["'](.+?)["']\)/);
  if (textMatch) {
    return textMatch[1];
  }

  // Check for text= selectors
  const textSelectorMatch = selector.match(/^text=(.+)$/);
  if (textSelectorMatch) {
    return textSelectorMatch[1];
  }

  // Don't return technical selectors
  if (selector.startsWith('#') || selector.startsWith('.') || selector.includes('[')) {
    return null;
  }

  return null;
}
