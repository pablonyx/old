import { useRef, useCallback } from 'react';
import { fetchTest } from '@/features/tests/api';
import type { StepDraft } from '@/generated';

interface StepModuleCache {
  steps: any[];
  fetchedAt: number;
}

const CACHE_TTL = 5 * 60 * 1000; // 5 minutes

export function useStepModuleCache() {
  const cacheRef = useRef<Map<string, StepModuleCache>>(new Map());

  const fetchStepModule = useCallback(async (moduleSlug: string): Promise<any> => {
    const cached = cacheRef.current.get(moduleSlug);

    // Check if cached and not expired
    if (cached && Date.now() - cached.fetchedAt < CACHE_TTL) {
      return { steps: cached.steps };
    }

    // Fetch fresh data
    const response = await fetchTest(moduleSlug);
    if (!response?.steps || response.steps.length === 0) {
      throw new Error(`Module test '${moduleSlug}' not found or has no steps`);
    }

    // Update cache
    cacheRef.current.set(moduleSlug, {
      steps: response.steps,
      fetchedAt: Date.now()
    });

    return response;
  }, []);

  const prefetchStepModules = useCallback(async (steps: StepDraft[]) => {
    const moduleSteps = steps.filter(s => s.type === 'STEP_MODULE' && s.payload.moduleSlug);
    const uniqueSlugs = Array.from(new Set(moduleSteps.map(s => s.payload.moduleSlug)));

    const promises = uniqueSlugs.map(slug =>
      fetchStepModule(slug).catch(err => {
        console.error(`Failed to prefetch module ${slug}:`, err);
      })
    );

    await Promise.all(promises);
  }, [fetchStepModule]);

  const clearCache = useCallback(() => {
    cacheRef.current.clear();
  }, []);

  return {
    fetchStepModule,
    prefetchStepModules,
    clearCache
  };
}
