import { makeClient } from '@shared/api/client';
import {
  AiApi,
  AssertRequest,
  AssertResponse,
  LocateResponse,
  NaturalLanguageCompileRequest,
  NaturalLanguageCompileResponse,
  CompilationApprovalRequest,
  CompilationApprovalResponse,
} from '@/generated';

const sdk = makeClient(AiApi);

/* ---------------------------------------------------------
 * shared header options
 * ---------------------------------------------------------*/
type HeaderOpts = {
  authorization?: string | null;
  wosUserId?: string | null;
};

/* ---------------------------------------------------------
 * mutations / commands
 * ---------------------------------------------------------*/
export const aiAssert = (
  body: AssertRequest,
  headers: HeaderOpts = {},
): Promise<AssertResponse> => {
  return sdk.aiAssertionApiV1AiAssertPost(
    { assertRequest: body },
    {
      headers: {
        ...(headers.authorization && { authorization: headers.authorization }),
        ...(headers.wosUserId && { 'wos-user-id': headers.wosUserId }),
      },
    },
  );
};

export const locateElement = (
  body: any,
  headers: HeaderOpts = {},
): Promise<LocateResponse> =>
  sdk.locateElementApiV1AiLocatePost(
    { body },
    {
      headers: {
        'Content-Type': 'application/json',
        ...(headers.authorization && { authorization: headers.authorization }),
        ...(headers.wosUserId && { 'wos-user-id': headers.wosUserId }),
      },
    }
  );

export const compileNaturalLanguage = (
  body: NaturalLanguageCompileRequest,
  headers: HeaderOpts = {},
): Promise<NaturalLanguageCompileResponse> =>
  sdk.compileNaturalLanguageApiV1AiCompilePost(
    { naturalLanguageCompileRequest: body },
    {
      headers: {
        'Content-Type': 'application/json',
        ...(headers.authorization && { authorization: headers.authorization }),
        ...(headers.wosUserId && { 'wos-user-id': headers.wosUserId }),
      },
    }
  );

export const approveCompilation = (
  body: CompilationApprovalRequest,
  headers: HeaderOpts = {},
): Promise<CompilationApprovalResponse> =>
  sdk.approveCompilationApiV1AiCompileApprovePost(
    { compilationApprovalRequest: body },
    {
      headers: {
        'Content-Type': 'application/json',
        ...(headers.authorization && { authorization: headers.authorization }),
        ...(headers.wosUserId && { 'wos-user-id': headers.wosUserId }),
      },
    }
  );

/* ---------------------------------------------------------
 * Cache operations using generated API client
 * ---------------------------------------------------------*/
export interface CacheCheckRequest {
  description: string;
  url: string;
  testId?: string;
  scope?: 'TEST' | 'GLOBAL';
}

export interface CacheCheckResponse {
  cached: boolean;
  result: any;
  confidence: number;
}

export const checkCompilationCache = async (
  body: CacheCheckRequest,
  headers: HeaderOpts = {},
): Promise<CacheCheckResponse> => {
  const response = await sdk.checkCompilationCacheEndpointApiV1AiCheckCompilationCachePost(
    {
      compilationCacheCheckRequest: body,
      authorization: headers.authorization ?? undefined,
      wosUserId: headers.wosUserId ?? undefined
    }
  );

  return response as CacheCheckResponse;
};

export interface CacheInvalidateRequest {
  description: string;
  testId?: string;
  url?: string;
}

export const invalidateCompilationCache = async (
  body: CacheInvalidateRequest,
  headers: HeaderOpts = {},
): Promise<{ success: boolean }> => {
  await sdk.invalidateCompilationCacheApiV1AiCompileInvalidatePost(
    {
      compilationCacheInvalidateRequest: {
        description: body.description,
        testId: body.testId,
        url: body.url || ''  // Provide empty string as default
      },
      authorization: headers.authorization ?? undefined,
      wosUserId: headers.wosUserId ?? undefined
    }
  );

  return { success: true };
};

export async function generateStepTitle(step: {
  type: string;
  payload: Record<string, any>;
}): Promise<{ title: string; confidence: string }> {
  const response = await sdk.generateStepTitleApiV1AiGenerateTitlePost(
    { requestBody: step }
  );

  return response as { title: string; confidence: string };
}

export async function generateStepDescription(step: {
  type: string;
  payload: Record<string, any>;
}): Promise<{ description: string; confidence: string }> {
  // For now, use the same endpoint as title generation
  const response = await sdk.generateStepTitleApiV1AiGenerateTitlePost(
    { requestBody: step }
  );

  const result = response as { title: string; confidence: string };
  return {
    description: result.title,
    confidence: result.confidence
  };
}

/* ---------------------------------------------------------
 * test generation
 * ---------------------------------------------------------*/
export interface TestGenerationRequest {
  goal: string;
  starting_url?: string;
}

export interface TestGenerationResponse {
  job_id: string;
  status: string;
  message?: string;
}

export async function generateTest(request: TestGenerationRequest): Promise<TestGenerationResponse> {
  const response = await fetch('/api/v1/ai/test-generator', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify(request),
  });

  if (!response.ok) {
    throw new Error('Failed to generate test');
  }

  return response.json();
}

/* ---------------------------------------------------------
 * raw sdk fallback
 * ---------------------------------------------------------*/
export { sdk as _sdk };

/* ---------------------------------------------------------
 * Re-export AI test generator API
 * ---------------------------------------------------------*/
export { aiApi } from '../api';
