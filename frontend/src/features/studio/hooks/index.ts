export * from './useTestSave';
export * from './useTestDetails';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, useEffect, useCallback } from 'react';
import { toast } from 'sonner';
import {
  fetchTest,
  _sdk as testsApi,
} from '@/features/tests/api';
// Note: The Test type from studio may be different from what the API expects.
// Consider moving to use types from @/generated directly.
import {  TestStep } from '../models';
import { generateStepId } from '../lib/testUtils';


// Hook for fetching a test
export const useTest = (slug: string, options = { enabled: true }) => {
  return useQuery({
    queryKey: ['test', slug],
    queryFn: () => fetchTest(slug),
    enabled: !!slug && options.enabled,
  });
};


// Hook for updating a test
export const useUpdateTest = (slug: string) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => {
      return testsApi.saveDraftStepsApiV1TestsSlugDraftSavePost({
        slug
      });
    },
    onSuccess: () => {
      toast.success('Test updated successfully');
      queryClient.invalidateQueries({ queryKey: ['test', slug] });
      queryClient.invalidateQueries({ queryKey: ['tests'] });
    },
    onError: (error: any) => {
      toast.error(`Failed to update test: ${error.message}`);
      throw error;
    }
  });
};

// Hook for deleting a test
export const useDeleteTest = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (testId: number) => testsApi.deleteTestCaseApiV1TestsIdDelete({ id: testId }),
    onSuccess: () => {
      toast.success('Test deleted successfully');
      queryClient.invalidateQueries({ queryKey: ['tests'] });
    },
    onError: (error: any) => {
      toast.error(`Failed to delete test: ${error.message}`);
      throw error;
    }
  });
};

// Hook for managing test steps locally
export const useTestSteps = (initialSteps: TestStep[] = []) => {
  const [steps, setSteps] = useState<TestStep[]>(initialSteps);

  // Update steps when initialSteps changes
  useEffect(() => {
    setSteps(initialSteps);
  }, [initialSteps]);

  // Add a step
  const addStep = useCallback((step: Omit<TestStep, 'id'>) => {
    const newStep: TestStep = {
      ...step,
      id: generateStepId()
    };
    setSteps(prev => [...prev, newStep]);
    return newStep;
  }, []);

  // Update a step
  const updateStep = useCallback((id: string, updates: Partial<TestStep>) => {
    setSteps(prev =>
      prev.map(step => step.id === id ? { ...step, ...updates } : step)
    );
  }, []);

  // Delete a step
  const deleteStep = useCallback((id: string) => {
    setSteps(prev => prev.filter(step => step.id !== id));
  }, []);

  // Move a step
  const moveStep = useCallback((sourceIndex: number, targetIndex: number) => {
    setSteps(prev => {
      const newSteps = [...prev];
      const [removed] = newSteps.splice(sourceIndex, 1);
      newSteps.splice(targetIndex, 0, removed);
      return newSteps;
    });
  }, []);

  // Duplicate a step
  const duplicateStep = useCallback((id: string) => {
    setSteps(prev => {
      const stepToDuplicate = prev.find(step => step.id === id);
      if (!stepToDuplicate) return prev;

      const duplicatedStep: TestStep = {
        ...stepToDuplicate,
        id: generateStepId()
      };

      const index = prev.findIndex(step => step.id === id);
      const newSteps = [...prev];
      newSteps.splice(index + 1, 0, duplicatedStep);
      return newSteps;
    });
  }, []);

  return {
    steps,
    setSteps,
    addStep,
    updateStep,
    deleteStep,
    moveStep,
    duplicateStep
  };
};

// Reexport all hooks from separate files
export { default as useSessionManager } from './useSessionManager';
export { default as useWebSocketConnection } from './useWebSocketConnection';
export { useWebSocketConnectionAdapter } from './useWebSocketConnectionAdapter';
export { default as useTestSave } from './useTestSave';
export { useTestDetails } from './useTestDetails';

export * from './useStepManagement';
export * from './useStepExecution';
export * from './useCompilation';
export * from './useWebSocketHandlers';
export * from './useStepModuleCache';
export * from './useRecordingSteps';
export * from './useTestScenarioTables';
export * from './useTestGenWebSocket';
export * from './useBrowserInitialization';
