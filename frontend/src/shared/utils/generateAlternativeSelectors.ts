/**
 * Generate alternative selectors from element attributes
 * Matches the logic in runner/handlers/VALIDATE_SELECTOR.js
 */
export function generateAlternativeSelectors(attributes: Record<string, any>, tagName: string, text: string): string[] {
  const selectors: string[] = [];

  // ID selector (most stable)
  if (attributes.id) {
    selectors.push(`#${attributes.id}`);
  }

  // data-testid (very stable)
  if (attributes['data-testid']) {
    selectors.push(`[data-testid="${attributes['data-testid']}"]`);
  }

  // Other data attributes
  Object.keys(attributes).forEach(key => {
    if (key.startsWith('data-') && key !== 'data-testid' && attributes[key]) {
      selectors.push(`[${key}="${attributes[key]}"]`);
    }
  });

  // Aria label
  if (attributes['aria-label']) {
    selectors.push(`[aria-label="${attributes['aria-label']}"]`);
  }

  // Text content (for buttons/links)
  if (text && ['button', 'a'].includes(tagName.toLowerCase())) {
    selectors.push(`:text-is("${text}")`);
    selectors.push(`:has-text("${text}")`);
  }

  // Role + text combination
  if (attributes.role && text) {
    selectors.push(`[role="${attributes.role}"]:has-text("${text}")`);
  }

  // Name attribute (for inputs)
  if (attributes.name) {
    selectors.push(`[name="${attributes.name}"]`);
  }

  // Type + name combination for inputs
  if (attributes.type && attributes.name) {
    selectors.push(`input[type="${attributes.type}"][name="${attributes.name}"]`);
  }

  // Placeholder (for inputs)
  if (attributes.placeholder) {
    selectors.push(`[placeholder="${attributes.placeholder}"]`);
  }

  return selectors;
}
