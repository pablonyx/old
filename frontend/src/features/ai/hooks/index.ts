import { useMutation, useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import * as api from '@/features/ai/api';
import type {
  AssertRequest,
  NaturalLanguageCompileRequest,
  CompilationApprovalRequest
} from '@/generated';

/* ---------------------------------------------------------
 * shared header options
 * ---------------------------------------------------------*/
type HeaderOpts = {
  authorization?: string | null;
  wosUserId?: string | null;
};

/* ---------------------------------------------------------
 * AI Assertion hook
 * ---------------------------------------------------------*/
export const useAiAssert = () =>
  useMutation({
    mutationFn: async ({
      body,
      headers = {}
    }: {
      body: AssertRequest;
      headers?: HeaderOpts
    }) => {
      // Validate multimodal requirements on frontend
      if ( !body.screenshot) {
        throw new Error('Screenshot is required for multimodal assertions');
      }

      // Validate screenshot size (rough check)
      if (body.screenshot) {
        const sizeInMB = body.screenshot.length / (1024 * 1024);
        if (sizeInMB > 10) {
          throw new Error(`Screenshot too large (${sizeInMB.toFixed(1)}MB). Maximum 10MB allowed.`);
        }
      }

      return api.aiAssert(body, headers);
    },
    onError: (error: any) => {
      console.error('AI Assertion failed:', error);

      // Parse error for user-friendly messages
      let userMessage = 'AI assertion failed';
      if (error.message?.includes('Screenshot too large')) {
        userMessage = error.message;
      } else if (error.message?.includes('Screenshot is required')) {
        userMessage = 'Visual assertion requires a screenshot';
      } else if (error.response?.status === 400) {
        userMessage = 'Invalid assertion request';
      } else if (error.response?.status >= 500) {
        userMessage = 'AI service temporarily unavailable';
      }

      // Could dispatch to a toast/notification system here
      console.error('User-friendly error:', userMessage);
    }
  });

/* ---------------------------------------------------------
 * AI Element Locate hook
 * ---------------------------------------------------------*/
export const useLocateElement = () =>
  useMutation({
    mutationFn: ({
      body,
      headers = {},
    }: {
      body: any;
      headers?: HeaderOpts;
    }) => api.locateElement(body, headers),
    onError: (error) => {
      console.error('Element location failed:', error);
      toast.error('Failed to locate element');
    },
  });

/* ---------------------------------------------------------
 * Natural Language Compilation hook
 * ---------------------------------------------------------*/
export const useCompileNaturalLanguage = () =>
  useMutation({
    mutationFn: ({
      body,
      headers = {},
    }: {
      body: NaturalLanguageCompileRequest;
      headers?: HeaderOpts;
    }) => api.compileNaturalLanguage(body, headers),
    onError: (error) => {
      console.error('Natural language compilation failed:', error);
      toast.error('Failed to compile natural language step');
    },
  });

/* ---------------------------------------------------------
 * Compilation Approval hook
 * ---------------------------------------------------------*/
export const useApproveCompilation = () => {
  return useMutation({
    mutationFn: ({
      body,
      headers = {},
    }: {
      body: CompilationApprovalRequest;
      headers?: HeaderOpts;
    }) => api.approveCompilation(body, headers),
    onSuccess: () => {
      toast.success('Compilation approved and cached');
    },
    onError: (error: any) => {
      console.error('Failed to approve compilation:', error);
      const message = error.response?.data?.detail || error.message || 'Failed to approve compilation';
      toast.error(message);
    },
  });
};

/* ---------------------------------------------------------
 * raw sdk fallback
 * ---------------------------------------------------------*/

export const useGenerateDescription = () => {
  return useMutation<
    { description: string; confidence: string },
    Error,
    { type: string; payload: Record<string, any> }
  >({
    mutationFn: async (step) => {
      return api.generateStepDescription(step);
    },
    onError: (error: any) => {
      console.error('Failed to generate description:', error);
      toast.error('Failed to generate step description');
    },
  });
};

export const useGenerateTitle = () => {
  return useMutation<
    { title: string; confidence: string },
    Error,
    { type: string; payload: Record<string, any> }
  >({
    mutationFn: (step) => api.generateStepTitle(step),
    onError: (error: any) => {
      console.error('Failed to generate title:', error);
      toast.error('Failed to generate step title');
    },
  });
};

/* ---------------------------------------------------------
 * Cache Checking hook
 * ---------------------------------------------------------*/
export const useCheckCompilationCache = () =>
  useMutation({
    mutationFn: ({
      body,
      headers = {},
    }: {
      body: api.CacheCheckRequest;
      headers?: HeaderOpts;
    }) => api.checkCompilationCache(body, headers),
    onError: () => {
      // Don't show toast for cache check failures as they're expected when no cache exists
    },
  });

/* ---------------------------------------------------------
 * Auto Cache Checking hook (for real-time cache status)
 * ---------------------------------------------------------*/
export const useCompilationCacheStatus = (
  description: string,
  url: string,
  testId?: string,
  enabled: boolean = true
) => {
  return useQuery({
    queryKey: ['compilation-cache', description, url, testId],
    queryFn: async () => {
      if (!description.trim()) {
        return { cached: false, result: null, confidence: 0 };
      }

      try {
        return await api.checkCompilationCache({
          description,
          url,
          testId,
          scope: 'TEST'
        });
      } catch {
        // Cache miss is expected, return default
        return { cached: false, result: null, confidence: 0 };
      }
    },
    enabled: enabled && description.trim().length > 0,
    staleTime: 1000 * 60 * 5, // 5 minutes
    retry: false, // Don't retry cache checks
  });
};

// Export the useDraftWebSocket hook
export { useDraftWebSocket } from './useDraftWebSocket';
