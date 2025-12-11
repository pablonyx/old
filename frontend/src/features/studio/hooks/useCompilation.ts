import { useState, useCallback } from 'react';
import { useCompileNaturalLanguage, useApproveCompilation } from '@/features/ai/hooks';
import type { StepDraft } from '@/generated';
import { checkCompilationCache, invalidateCompilationCache } from '../../ai/api';

interface UseCompilationProps {
  localSteps: StepDraft[];
  updateLocalStep: (stepId: string, patch: Record<string, any>, source: 'user' | 'auto') => void;
  lastSnapshotHtml: string;
  currentBrowserUrl: string;
  startUrl?: string | null;
  testSlug: string;
  addWsDebug: (message: string) => void;
  wsRef: React.MutableRefObject<WebSocket | null>;
}

export function useCompilation({
  localSteps,
  updateLocalStep,
  lastSnapshotHtml,
  currentBrowserUrl,
  startUrl,
  testSlug,
  addWsDebug,
  wsRef
}: UseCompilationProps) {
  const [compilationModalOpen, setCompilationModalOpen] = useState(false);
  const [currentCompilationStep, setCurrentCompilationStep] = useState<any>(null);
  const [compilationResult, setCompilationResult] = useState<any>(null);

  const compileNaturalLanguage = useCompileNaturalLanguage();
  const approveCompilation = useApproveCompilation();

  // Check compilation cache
  const checkCompilationCacheLocal = useCallback(async (description: string, url: string, testId: string): Promise<any> => {
    try {
      const data = await checkCompilationCache({
        description,
        url,
        testId
      });

      return data.cached ? data.result : null;
    } catch (error) {
      console.error('Failed to check compilation cache:', error);
      return null;
    }
  }, []);

  // Handle natural language compilation
  const handleCompileNaturalLanguage = useCallback(async (stepId: string, description?: string) => {
    const step = localSteps.find(s => s.payload.id === stepId);
    if (!step) return;

    const stepDescription = description || step.payload.title || step.payload.description;
    if (!stepDescription?.trim()) {
      addWsDebug('Cannot compile step without description');
      return;
    }

    try {
      addWsDebug('Compiling natural language step...');

      updateLocalStep(stepId, { compilationError: null }, 'user');

      const cachedResult = await checkCompilationCacheLocal(
        stepDescription,
        currentBrowserUrl || startUrl || 'https://example.com',
        testSlug
      );

      if (cachedResult) {
        const newStep = {
          ...step,
          type: cachedResult.stepType as any,
          payload: {
            ...cachedResult.payload,
            id: stepId,
            title: stepDescription,
            description: stepDescription,
            creationMode: step.payload.creationMode || 'natural',
            isCompiled: true
          }
        };

        const event = new CustomEvent('studio:changeStepType', {
          detail: { stepId, newStep }
        });
        window.dispatchEvent(event);

        addWsDebug('Applied cached compilation');
        return;
      }

      if (wsRef.current) {
        const snapshotId = `compile-snapshot-${Date.now()}`;
        wsRef.current.send(JSON.stringify({
          type: 'domSnapshot',
          id: snapshotId
        }));

        await new Promise(resolve => setTimeout(resolve, 500));
      }

      const result = await compileNaturalLanguage.mutateAsync({
        body: {
          description: stepDescription,
          html: lastSnapshotHtml || '',
          url: currentBrowserUrl || startUrl || 'https://example.com',
          testId: testSlug,
          existingSteps: localSteps.slice(0, localSteps.findIndex(s => s.payload.id === stepId))
        }
      });

      setCurrentCompilationStep(step);
      setCompilationResult(result);
      setCompilationModalOpen(true);

      window.dispatchEvent(new CustomEvent('studio:compilationResult', {
        detail: { stepId }
      }));

    } catch (error: any) {
      console.error('Failed to compile:', error);

      let errorMessage = 'Failed to compile. Try rephrasing your description.';
      let suggestion = '';

      const errorStr = error.message || error.toString();
      if (errorStr.includes('too complex')) {
        errorMessage = 'This description is too complex.';
        suggestion = 'Try breaking it into multiple simpler steps.';
      } else if (errorStr.includes('ambiguous')) {
        errorMessage = 'This description is ambiguous.';
        suggestion = 'Be more specific about which element to interact with.';
      } else if (errorStr.includes('timeout')) {
        errorMessage = 'The AI service is temporarily unavailable.';
        suggestion = 'Please try again in a moment.';
      }

      const fullError = suggestion ? `${errorMessage} ${suggestion}` : errorMessage;

      updateLocalStep(stepId, {
        compilationError: fullError,
        isCompiled: false
      }, 'user');

      addWsDebug(`Compilation failed: ${fullError}`);
    } finally {
      window.dispatchEvent(new CustomEvent('studio:compilationResult', {
        detail: { stepId }
      }));
    }
  }, [localSteps, lastSnapshotHtml, currentBrowserUrl, startUrl, testSlug, updateLocalStep, addWsDebug, compileNaturalLanguage, wsRef, checkCompilationCacheLocal]);

  // Handle recompilation (invalidates cache)
  const handleRecompileNaturalLanguage = useCallback(async (stepId: string) => {
    const step = localSteps.find(s => s.payload.id === stepId);
    if (!step) return;

    try {
      await invalidateCompilationCache({
        description: step.payload.title || step.payload.description,
        testId: testSlug,
        url: currentBrowserUrl || startUrl || 'https://example.com'
      });

      updateLocalStep(stepId, {
        isCompiled: false,
        compiledType: '',
        compiledPayload: '',
        compilationError: null
      }, 'user');

      setTimeout(() => {
        handleCompileNaturalLanguage(stepId);
      }, 100);

    } catch (error) {
      console.error('Failed to invalidate cache:', error);
      handleCompileNaturalLanguage(stepId);
    }
  }, [localSteps, testSlug, currentBrowserUrl, startUrl, updateLocalStep, handleCompileNaturalLanguage]);

  // Handle approve compilation
  const handleApproveCompilation = useCallback(async () => {
    if (!currentCompilationStep || !compilationResult) {
      return;
    }

    const originalTitle = currentCompilationStep.payload.title;

    try {
      await approveCompilation.mutateAsync({
        body: {
          title: originalTitle,
          testId: testSlug,
          url: currentBrowserUrl || startUrl || 'https://example.com',
          approvedCompilation: compilationResult.suggestion,
        }
      });

      const newStep = {
        ...currentCompilationStep,
        type: compilationResult.suggestion.stepType as any,
        payload: {
          ...compilationResult.suggestion.payload,
          id: currentCompilationStep.payload.id,
          title: originalTitle,
          description: originalTitle,
          creationMode: currentCompilationStep.payload.creationMode || 'natural',
          isCompiled: true,
          compilationError: null,
          type: compilationResult.suggestion.stepType
        }
      };

      const event = new CustomEvent('studio:changeStepType', {
        detail: { stepId: currentCompilationStep.payload.id, newStep }
      });
      window.dispatchEvent(event);

      setCompilationModalOpen(false);
      setCurrentCompilationStep(null);
      setCompilationResult(null);

      addWsDebug('Natural language step compiled and cached successfully');

    } catch (error: any) {
      console.error('Failed to approve compilation:', error);

      const errorMessage = error.response?.data?.detail || error.message || 'Failed to approve compilation';

      updateLocalStep(currentCompilationStep.payload.id, {
        compilationError: errorMessage
      }, 'user');

      setCompilationModalOpen(false);

      addWsDebug(`Approval error: ${errorMessage}`);

      window.dispatchEvent(new CustomEvent('studio:showError', {
        detail: {
          title: 'Compilation Approval Failed',
          message: errorMessage
        }
      }));
    }
  }, [currentCompilationStep, compilationResult, testSlug, currentBrowserUrl, startUrl, approveCompilation, updateLocalStep, addWsDebug]);

  return {
    compilationModalOpen,
    setCompilationModalOpen,
    currentCompilationStep,
    compilationResult,
    handleCompileNaturalLanguage,
    handleRecompileNaturalLanguage,
    handleApproveCompilation
  };
}
