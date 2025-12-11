import { makeClient } from '@/shared/api/client';
import {
  AiApi,
  AssertRequest,
  NaturalLanguageCompileRequest,
  CompilationApprovalRequest
} from '@/generated';

const sdk = makeClient(AiApi);

// Type for header options
type HeaderOpts = {
  authorization?: string | null;
  wosUserId?: string | null;
};

// Export AI assertion function
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export const aiAssert = (body: AssertRequest, _headers: HeaderOpts = {}) =>
  sdk.aiAssertionApiV1AiAssertPost({ assertRequest: body });

// Export locate element function
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export const locateElement = (body: any, _headers: HeaderOpts = {}) =>
  sdk.locateElementApiV1AiLocatePost({ body });

// Export natural language compilation function
export const compileNaturalLanguage = (body: NaturalLanguageCompileRequest, headers: HeaderOpts = {}) =>
  sdk.compileNaturalLanguageApiV1AiCompilePost({
    naturalLanguageCompileRequest: body,
    ...headers
  });

// Export approve compilation function
export const approveCompilation = (body: CompilationApprovalRequest, headers: HeaderOpts = {}) =>
  sdk.approveCompilationApiV1AiCompileApprovePost({
    compilationApprovalRequest: body,
    ...headers
  });

// Export generate step title
export const generateStepTitle = async (step: { type: string; payload: Record<string, any> }) => {
  const result = await sdk.generateStepTitleApiV1AiGenerateTitlePost({ requestBody: step });
  // Transform the response to match expected format
  return {
    title: result.title || '',
    confidence: result.confidence || 'low'
  };
};

// Note: generateStepDescription is not available in the current API
// It seems to be referenced in hooks but not implemented in the backend
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export const generateStepDescription = async (_step: { type: string; payload: Record<string, any> }) => {
  // Placeholder - this endpoint doesn't exist yet
  return { description: '', confidence: 'low' };
};

// Type for cache check request
export interface CacheCheckRequest {
  description: string;
  url: string;
  testId?: string;
  scope?: 'TEST' | 'GLOBAL';
}

// Export check compilation cache
export const checkCompilationCache = (body: CacheCheckRequest, headers: HeaderOpts = {}) =>
  sdk.checkCompilationCacheEndpointApiV1AiCheckCompilationCachePost({
    compilationCacheCheckRequest: body,
    ...headers
  });

// Export invalidate compilation cache
export const invalidateCompilationCache = (body: { description: string; url: string; testId?: string }) =>
  sdk.invalidateCompilationCacheApiV1AiCompileInvalidatePost({ compilationCacheInvalidateRequest: body });

interface TestGeneratorRequest {
  goal: string;
  base_url?: string;
  suite_id?: number;
  business_logic?: string;
  start_from_logged_in_state?: boolean;
  auth_module_id?: number;
}

interface TestGeneratorResponse {
  job_id: string;
  task_id: string;
  status: string;
  message: string;
  websocket_url: string;
}

interface TestGeneratorStatus {
  job_id: string;
  status: string;
  goal: string;
  base_url: string;
  test_yaml?: string;
  test_json?: any;
  error_message?: string;
  started_at?: string;
  completed_at?: string;
  clarifications_count: number;
}

export interface DraftTest {
  id: number;
  job_id: string;
  goal: string;
  base_url: string | null;
  status: 'pending' | 'generating' | 'waiting_clarification' | 'completed' | 'failed' | 'promoted';
  error_message: string | null;
  clarification_question: string | null;
  test_yaml: string | null;
  test_json?: {
    name: string;
    description?: string;
    steps: any[];
  };
  agent_trace: any[] | null;
  suite_id: number | null;
  created_by_id: number;
  created_at: string;
  updated_at: string;
  started_at?: string;
  completed_at?: string;
  has_clarifications?: boolean;
  exploration_history?: Array<{
    timestamp: string;
    tool: string;
    description?: string;
  }>;
  rrweb_url?: string;
  rrweb_event_count?: number;
  duration_ms?: number;
}

export const aiApi = {
  async postTestGenerator(data: TestGeneratorRequest): Promise<TestGeneratorResponse> {
    const response = await fetch(`/api/v1/ai/test-generator`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      credentials: 'include', // Include cookies for authentication
      body: JSON.stringify(data),
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.detail || 'Failed to start test generation');
    }

    return response.json();
  },

  async getTestGeneratorJobId(jobId: string): Promise<TestGeneratorStatus> {
    const response = await fetch(`/api/v1/ai/test-generator/${jobId}`, {
      method: 'GET',
      headers: {
        'Content-Type': 'application/json',
      },
      credentials: 'include', // Include cookies for authentication
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.detail || 'Failed to get test generation status');
    }

    return response.json();
  },

  async listDrafts(params?: { suite_id?: number; status?: string }): Promise<DraftTest[]> {
    const queryParams = new URLSearchParams();
    if (params?.suite_id) queryParams.append('suite_id', params.suite_id.toString());
    if (params?.status) queryParams.append('status', params.status);

    const response = await fetch(`/api/v1/ai/drafts?${queryParams.toString()}`, {
      method: 'GET',
      headers: {
        'Content-Type': 'application/json',
      },
      credentials: 'include',
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.detail || 'Failed to list draft tests');
    }

    return response.json();
  },

  async answerClarification(jobId: string, answer: string): Promise<{ success: boolean }> {
    const response = await fetch(`/api/v1/ai/drafts/${jobId}/answer`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      credentials: 'include',
      body: JSON.stringify({ answer }),
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.detail || 'Failed to answer clarification');
    }

    return response.json();
  },

  async promoteDraft(jobId: string): Promise<{ status: string; test_id: number; slug: string; message: string }> {
    const response = await fetch(`/api/v1/ai/drafts/${jobId}/promote`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      credentials: 'include',
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.detail || 'Failed to promote draft');
    }

    return response.json();
  },

  async deleteDraft(jobId: string): Promise<{ success: boolean }> {
    const response = await fetch(`/api/v1/ai/drafts/${jobId}`, {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
      },
      credentials: 'include',
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.detail || 'Failed to delete draft');
    }

    return response.json();
  },
};

// Export convenience functions
export const generateTestWithAI = aiApi.postTestGenerator;
export const listDraftTests = aiApi.listDrafts;
export const answerClarification = aiApi.answerClarification;
export const promoteDraft = aiApi.promoteDraft;
export const deleteDraft = aiApi.deleteDraft;

// Export types
export type { TestGeneratorRequest as TestGenerationRequest, TestGeneratorResponse as TestGenerationResponse };
