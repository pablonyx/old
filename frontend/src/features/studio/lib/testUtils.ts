/**
 * Utility functions for the studio feature
 */

/**
 * Formats a test step for display
 */
export const formatStepTitle = (stepType: string, params: Record<string, any> = {}): string => {
  switch (stepType) {
    case 'click':
      return params.selector ? `Click "${truncateText(params.selector, 30)}"` : 'Click element';
    case 'type':
      return params.text
        ? `Type "${truncateText(params.text, 20)}" into "${truncateText(params.selector || '', 20)}"`
        : 'Type text';
    case 'navigate':
      return params.url ? `Navigate to "${truncateText(params.url, 30)}"` : 'Navigate to URL';
    case 'wait':
      return params.milliseconds
        ? `Wait for ${params.milliseconds}ms`
        : 'Wait for timeout';
    case 'assert-visible':
      return params.selector
        ? `Assert "${truncateText(params.selector, 30)}" is visible`
        : 'Assert element is visible';
    case 'assert-text':
      return params.text
        ? `Assert text "${truncateText(params.text, 20)}" in "${truncateText(params.selector || '', 20)}"`
        : 'Assert text content';
    default:
      return stepType;
  }
};

/**
 * Truncates text with ellipsis if it exceeds maxLength
 */
export const truncateText = (text: string, maxLength: number): string => {
  if (!text) return '';
  if (text.length <= maxLength) return text;
  return `${text.substring(0, maxLength)}...`;
};

/**
 * Validates a step's parameters
 * Returns error message if invalid, null if valid
 */
export const validateStepParams = (
  stepType: string,
  params: Record<string, any>
): string | null => {
  switch (stepType) {
    case 'click':
      if (!params.selector) return 'Selector is required';
      break;
    case 'type':
      if (!params.selector) return 'Selector is required';
      if (!params.text) return 'Text is required';
      break;
    case 'navigate':
      // if (!params.url) return 'URL is required';
      // try {
      //   new URL(params.url.startsWith('http') ? params.url : `http://${params.url}`);
      // } catch {
      //   return 'Invalid URL format';
      // }
      break;
    case 'wait':
      if (!params.milliseconds) return 'Wait time is required';
      if (isNaN(Number(params.milliseconds))) return 'Wait time must be a number';
      if (Number(params.milliseconds) < 0) return 'Wait time must be positive';
      break;
    case 'assert-visible':
      if (!params.selector) return 'Selector is required';
      break;
    case 'assert-text':
      if (!params.selector) return 'Selector is required';
      if (!params.text) return 'Text to assert is required';
      break;
    default:
      return null;
  }
  return null;
};

/**
 * Generates a unique ID for a step
 */
export const generateStepId = (): string => {
  return Math.random().toString(36).substring(2, 10);
};

/**
 * Groups step types by category
 */
export const groupStepsByCategory = (steps: Array<{ category: string; id: string; name: string }>) => {
  return steps.reduce((acc, step) => {
    if (!acc[step.category]) {
      acc[step.category] = [];
    }
    acc[step.category].push(step);
    return acc;
  }, {} as Record<string, Array<{ id: string; name: string; category: string }>>);
};

/**
 * Determines if a step is an assertion
 */
export const isAssertionStep = (stepType: string): boolean => {
  return stepType.startsWith('assert-');
};

/**
 * Extracts selectors from steps for easy access
 */
export const extractSelectorsFromSteps = (steps: Array<{ type: string; params: Record<string, any> }>): string[] => {
  return steps
    .filter(step => step.params?.selector)
    .map(step => step.params.selector)
    .filter((selector, index, self) => self.indexOf(selector) === index); // Unique selectors
};
