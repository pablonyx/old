import { useSuites } from './index';

/**
 * Hook to get the default suite ID for creating tests.
 * Returns the first suite in the organization, or undefined if none exist.
 */
export function useDefaultSuiteId(): number | undefined {
  const { data: suites = [] } = useSuites({ limit: 1 });

  // Return the first suite's ID, which should be "Uncategorized" or the first available suite
  return suites.length > 0 ? suites[0].id : undefined;
}
