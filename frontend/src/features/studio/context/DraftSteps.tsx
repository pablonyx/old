'use client';

import { createTestVersionDirect } from '@/features/tests/api';
import { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { toast } from 'sonner';
import { draftToYaml } from '@/shared/testUtils';
import { useDraftSteps as useDraftStepsQuery, useAddDraftStep, useUpdateDraftStep, useSaveDraftStepsAsVersion, useTest } from '@/features/tests/hooks';
import { StepDraft, TestVersionCreate } from '@/generated';
import { createTest } from '@/features/tests';
import { migrateStepDraft } from '@/features/studio/utils/migrate';

// Define the context interface
interface DraftStepsContextProps {
  draftSteps: StepDraft[];
  setDraftSteps: React.Dispatch<React.SetStateAction<StepDraft[]>>;
  addDraftStep: (step: StepDraft) => Promise<boolean>;
  saveDraftSteps: (testSlug: string) => Promise<boolean>;
  saveDraftAsTestVersion: (slug: string, name?: string, description?: string, baseUrl?: string) => Promise<boolean>;
  loadDraftSteps: (testSlug: string) => Promise<boolean>;
  createTestCase: (slug: string, name?: string, description?: string, baseUrl?: string) => Promise<boolean>;
  clearDraftSteps: () => void;
  updateDraftStep: (id: string, patch: Record<string, any>) => Promise<boolean>;
  testSlug: string;
  setTestSlug: (slug: string) => void;
  additionalSteps: StepDraft[];
  setAdditionalSteps: (steps: StepDraft[]) => void;
}

// Create the context with default values
const DraftStepsContext = createContext<DraftStepsContextProps>({
  draftSteps: [],
  setDraftSteps: () => { },
  addDraftStep: async () => false,
  saveDraftSteps: async () => false,
  saveDraftAsTestVersion: async () => false,
  loadDraftSteps: async () => false,
  createTestCase: async () => false,
  clearDraftSteps: () => { },
  updateDraftStep: async () => false,
  testSlug: 'demo-test',
  setTestSlug: () => { },
  additionalSteps: [],
  setAdditionalSteps: () => { },
});

// Helper to ensure timestamp is always a Date instance and migrate payload
const normalise = (s: any): StepDraft => {
  const migrated = migrateStepDraft({
    ...s,
    // safeguard: server returns ISO string, keep Date internally
    timestamp:
      s.timestamp instanceof Date ? s.timestamp : new Date(s.timestamp ?? Date.now()),
  });
  return migrated;
};

// Create a provider component
export function DraftStepsProvider({
  children,
  initialSlug,
  initialDraftSteps,
  initialAuthSteps
}: {
  children: ReactNode;
  initialSlug?: string;
  initialDraftSteps?: StepDraft[];
  initialAuthSteps?: StepDraft[];
}) {
  // const defaultSuiteId = useDefaultSuiteId(); // TODO: Remove if not needed
  const [draftSteps, setDraftSteps] = useState<StepDraft[]>(() => {
    return (initialDraftSteps || []).map(normalise);
  });
  const [additionalSteps, setAdditionalSteps] = useState<StepDraft[]>(() => {
    return (initialAuthSteps || []).map(normalise);
  });
  const [testSlug, setTestSlug] = useState<string>(() => {
    if (initialSlug) return initialSlug;
    const timestamp = new Date().getTime();
    return `test-${timestamp}`;
  });

  // Hooks for draft step operations
  // Only fetch if we don't have initial data
  const { data: loadedDraftSteps } = useDraftStepsQuery(testSlug);
  const { data: testData } = useTest(testSlug); // Get test with saved steps
  const addDraftStepMutation = useAddDraftStep(testSlug);
  const updateDraftStepMutation = useUpdateDraftStep(testSlug);
  const saveDraftStepsAsVersionMutation = useSaveDraftStepsAsVersion(testSlug);

  // Track if we've loaded initial data
  const [hasLoadedInitialData, setHasLoadedInitialData] = useState(false);

  // Reset hasLoadedInitialData when testSlug changes
  useEffect(() => {
    setHasLoadedInitialData(false);
  }, [testSlug]);


  useEffect(() => {
    // Only sync from server on initial load, not on every update
    if (hasLoadedInitialData) {
      return;
    }

    // If we have drafts from server, use them
    if (loadedDraftSteps && (!initialDraftSteps || initialDraftSteps.length === 0)) {
      // Sort by order field before setting
      const sortedSteps = (loadedDraftSteps as StepDraft[])
        .map(normalise)
        .sort((a, b) => (a.payload?.order || 0) - (b.payload?.order || 0));
      setDraftSteps(sortedSteps);
      setHasLoadedInitialData(true);
    }
    // If no drafts but we have saved steps, just mark as loaded
    // Don't auto-convert to drafts - wait for user edits
    else if (!loadedDraftSteps && testData?.steps && testData.steps.length > 0 && draftSteps.length === 0) {
      setHasLoadedInitialData(true);
    }
  }, [loadedDraftSteps, initialDraftSteps, testData, draftSteps.length, hasLoadedInitialData, testSlug]);

  // Add a draft step
  const addDraftStep = async (step: StepDraft): Promise<boolean> => {
    try {
      // Ensure the step is migrated before saving
      const migratedStep = normalise(step);

      await addDraftStepMutation.mutateAsync(migratedStep);

      // Also update local state
      setDraftSteps(prev => [...prev, migratedStep]);

      return true;
    } catch (error) {
      console.error('[DraftSteps] Failed to add draft step:', error);
      return false;
    }
  };

  // Update a draft step by ID
  const updateDraftStep = async (id: string, patch: Record<string, any>): Promise<boolean> => {
    try {
      const stepIndex = draftSteps.findIndex(step => step.payload.id === id);
      if (stepIndex === -1) {
        console.error('[DraftSteps] Step not found in drafts:', id);
        return false;
      }

      const updatedStep: StepDraft = {
        ...draftSteps[stepIndex],
        payload: {
          ...draftSteps[stepIndex].payload,
          ...patch,
        },
      };

      // guarantee timestamp is Date before serialisation and apply migration
      const safeStep = normalise(updatedStep);

      // Update local state optimistically
      setDraftSteps(prev => {
        const next = [...prev];
        next[stepIndex] = safeStep;
        return next;
      });

      // Fire and forget - we don't wait for the mutation
      // This prevents blocking the UI and the optimistic update handles the cache
      updateDraftStepMutation.mutate({ stepId: id, stepDraft: safeStep });

      return true;
    } catch (error) {
      console.error('[DraftSteps] Error in updateDraftStep:', error);
      return false;
    }
  };

  // Save all draft steps as a test version
  const saveDraftSteps = async (_slug: string): Promise<boolean> => {
    try {
      await saveDraftStepsAsVersionMutation.mutateAsync();
      setDraftSteps([]);
      return true;
    } catch (error) {
      console.error('[DraftSteps] Save failed:', error);
      return false;
    }
  };

  // Load draft steps for a test slug (just sets the slug, hook will refetch)
  const loadDraftSteps = async (slug: string): Promise<boolean> => {
    setTestSlug(slug);
    return true;
  };

  // Clear all draft steps
  const clearDraftSteps = () => {
    setDraftSteps([]);
  };

  // Create a new test case (still uses direct API for now)
  const createTestCase = async (
    slug: string,
    name?: string,
    description?: string,
  ): Promise<boolean> => {
    try {
      // Use the proper API wrapper instead of raw fetch


      await createTest({
        slug,
        name: name || slug.replace('-', ' ').replace(/\b\w/g, char => char.toUpperCase()),
        description: description || `Test case for ${slug}`,
        default_tags: [],
        suite_id: 1, // TODO: Get suite ID from context or use a default suite
      });

      toast.success(`Test case "${slug}" created`);
      return true;
    } catch {
      toast.error('Failed to create test case');
      return false;
    }
  };

  // Save draft steps directly as a TestVersion (still uses direct API for now)
  const saveDraftAsTestVersion = async (
    slug: string,
    name?: string,
    description?: string,
  ): Promise<boolean> => {
    if (draftSteps.length === 0) {
      toast.error('No steps to save');
      return false;
    }
    try {
      let displayName = name;
      if (!displayName) {
        if (slug.match(/^test-\d+$/)) {
          const date = new Date().toLocaleDateString();
          displayName = `New Test (${date})`;
        } else {
          displayName = slug.replace(/-/g, ' ').replace(/\b\w/g, l => l.toUpperCase());
        }
      }
      const yamlContent = draftToYaml(slug, displayName, draftSteps);

      // Call the direct save endpoint if steps are provided, otherwise use the draft save
      if (draftSteps.length > 0) {
        // Direct save

        const payload: TestVersionCreate = {
          branch: 'main',
          name: displayName,
          slug: slug,
          description: description || '',
          yaml_blob: yamlContent,
          steps: draftSteps.map((draft, index) => ({
            type: draft.type,
            payload: draft.payload,
            order: index
          }))
        };

        await createTestVersionDirect(payload);
        toast.success('Test saved successfully');
        return true;
      } else {
        console.error('Failed to save test: no steps provided');
        toast.error('Failed to save test');
        return false;
      }
    } catch (error) {
      console.error('Failed to save test version:', error);
      toast.error('Failed to save test version');
      return false;
    }
  };

  return (
    <DraftStepsContext.Provider
      value={{
        draftSteps,
        setDraftSteps,
        addDraftStep,
        saveDraftSteps,
        saveDraftAsTestVersion,
        loadDraftSteps,
        createTestCase,
        clearDraftSteps,
        updateDraftStep,
        testSlug,
        setTestSlug,
        setAdditionalSteps,
        additionalSteps,
      }}
    >
      {children}
    </DraftStepsContext.Provider>
  );
}

// Create a hook to use the context
export function useDraftSteps() {
  return useContext(DraftStepsContext);
}


export type { StepDraft } from '@/generated';
