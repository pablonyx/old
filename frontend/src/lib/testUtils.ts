import yaml from 'js-yaml';
import { StepDraft } from '@/features/studio/context/DraftSteps';

/**
 * Converts draft steps to a YAML string for saving to the backend
 */
export function draftToYaml(slug: string, name: string, steps: StepDraft[]) {
  // Create the YAML object structure
  const yamlObj = {
    schemaVersion: "1.0.0",
    name: name || slug.replace('-', ' ').replace(/\b\w/g, l => l.toUpperCase()),
    slug,
    tags: [],
    branch: "main",
    steps: steps.map((step) => ({
      ...step.payload,      // This preserves the original structure of each action
    })),
  };

  // Convert to YAML string with options to make it more readable
  return yaml.dump(yamlObj, {
    noRefs: true,
    indent: 2,
    lineWidth: 100
  });
}

/**
 * Formats a slug from a test name
 */
export function nameToSlug(name: string) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')  // Replace non-alphanumeric with hyphens
    .replace(/^-|-$/g, '')        // Remove leading/trailing hyphens
    .substring(0, 50);            // Limit length
}

/**
 * Formats a display name from a slug
 */
export function slugToName(slug: string) {
  return slug
    .replace(/-/g, ' ')
    .replace(/\b\w/g, l => l.toUpperCase());  // Capitalize first letter of each word
}
