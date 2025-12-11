import { useState, useCallback, useRef, useEffect } from 'react';
import { useDraftSteps } from '../context/DraftSteps';
import type { StepDraft } from '@/generated';
import { migrateStepDrafts } from '../utils/migrate';

interface StepEditTracker {
  stepId: string;
  userEditedFields: Set<string>;
  lastUserEdit: number;
}

export function useStepManagement(
  initialLocalSteps?: StepDraft[],
) {
  const { draftSteps, updateDraftStep } = useDraftSteps();

  // Helper to normalize timestamps
  const normalizeStep = useCallback((step: StepDraft): StepDraft => ({
    ...step,
    timestamp: step.timestamp instanceof Date ? step.timestamp : new Date(step.timestamp ?? Date.now()),
  }), []);

  // Local state that uses initial data immediately, falls back to context
  const [localSteps, setLocalSteps] = useState<StepDraft[]>(() => {
    if (initialLocalSteps && initialLocalSteps.length > 0) {
      return migrateStepDrafts(initialLocalSteps.map(normalizeStep));
    }
    return migrateStepDrafts(draftSteps.map(normalizeStep));
  });

  // Track which fields were edited by users vs auto-generated
  const [editTrackers, setEditTrackers] = useState<Map<string, StepEditTracker>>(new Map());

  // Debounced save queue
  const pendingSaves = useRef<Map<string, NodeJS.Timeout>>(new Map());
  const DEBOUNCE_DELAY = 500;
  const isUpdatingRef = useRef(false);

  // Track if we've initialized from context
  const hasInitializedRef = useRef(false);

  // Smart sync that doesn't overwrite pending changes or initial data
  useEffect(() => {
    // Skip if we're currently updating
    if (isUpdatingRef.current) return;

    // Skip if we have initial data that takes precedence
    if (initialLocalSteps && initialLocalSteps.length > 0) {
      hasInitializedRef.current = true;
      return;
    }

    // Only sync from context on first load when we have no local steps
    if (!hasInitializedRef.current && draftSteps.length > 0 && localSteps.length === 0) {
      // Sort by order before setting
      const sortedDrafts = [...draftSteps].sort((a, b) =>
        (a.payload?.order || 0) - (b.payload?.order || 0)
      );
      setLocalSteps(migrateStepDrafts(sortedDrafts.map(normalizeStep)));
      hasInitializedRef.current = true;
    }

    // After initialization, never sync from context (trust local state)
  }, [draftSteps, initialLocalSteps, normalizeStep, localSteps.length]);

  // Debounced backend save function
  const debouncedSave = useCallback((stepId: string, patch: Record<string, any>) => {
    const existingTimeout = pendingSaves.current.get(stepId);
    if (existingTimeout) {
      clearTimeout(existingTimeout);
    }

    const timeout = setTimeout(async () => {
      try {
        isUpdatingRef.current = true;
        await updateDraftStep(stepId, patch);
        pendingSaves.current.delete(stepId);
      } catch (error) {
        console.error('Failed to save step update:', error);
      } finally {
        isUpdatingRef.current = false;
      }
    }, DEBOUNCE_DELAY);

    pendingSaves.current.set(stepId, timeout);
  }, [updateDraftStep]);

  // Smart update function that respects user edits
  const updateLocalStep = useCallback((
    stepId: string,
    patch: Record<string, any>,
    source: 'user' | 'auto' = 'user'
  ) => {
    setLocalSteps(prevSteps => {
      const stepIndex = prevSteps.findIndex(s => s.payload.id === stepId);
      if (stepIndex === -1) return prevSteps;

      const currentStep = prevSteps[stepIndex];
      const finalPatch = { ...patch };

      // If this is an auto update, respect user-edited fields
      if (source === 'auto') {
        const tracker = editTrackers.get(stepId);
        if (tracker) {
          const recentEditThreshold = Date.now() - 10000; // 10 seconds
          if (tracker.lastUserEdit > recentEditThreshold) {
            tracker.userEditedFields.forEach(field => {
              if (field in finalPatch) {
                delete finalPatch[field];
              }
            });
          }
        }
      }

      // If this is a user edit, track the fields
      if (source === 'user') {
        setEditTrackers(prev => {
          const newTrackers = new Map(prev);
          const tracker = newTrackers.get(stepId) || {
            stepId,
            userEditedFields: new Set(),
            lastUserEdit: 0
          };

          Object.keys(patch).forEach(field => {
            tracker.userEditedFields.add(field);
          });
          tracker.lastUserEdit = Date.now();

          newTrackers.set(stepId, tracker);
          return newTrackers;
        });
      }

      const updatedSteps = [...prevSteps];

      // Special handling for cache - preserve existing cache unless explicitly updating it
      const mergedPayload = { ...currentStep.payload };

      // Apply the patch, but handle cache specially
      Object.entries(finalPatch).forEach(([key, value]) => {
        if (key === 'cache' && currentStep.payload.cache && value) {
          // Merge cache objects instead of overwriting
          mergedPayload.cache = {
            ...currentStep.payload.cache,
            ...value
          };
        } else {
          mergedPayload[key] = value;
        }
      });

      // Preserve cache if it exists and patch doesn't explicitly update it
      if (currentStep.payload.cache && !('cache' in finalPatch)) {
        mergedPayload.cache = currentStep.payload.cache;
      }

      updatedSteps[stepIndex] = {
        ...currentStep,
        payload: mergedPayload
      };

      if (Object.keys(finalPatch).length > 0) {
        debouncedSave(stepId, finalPatch);
      }

      return updatedSteps;
    });
  }, [editTrackers, debouncedSave]);

  // Cleanup pending saves on unmount
  useEffect(() => {
    const currentPendingSaves = pendingSaves.current;
    return () => {
      if (currentPendingSaves) {
        currentPendingSaves.forEach(timeout => clearTimeout(timeout));
        currentPendingSaves.clear();
      }
    };
  }, []);

  return {
    localSteps,
    setLocalSteps,
    updateLocalStep,
    editTrackers,
    setEditTrackers,
    pendingSaves,
    isUpdatingRef,
    normalizeStep
  };
}
