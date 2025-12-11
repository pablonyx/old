import { z } from 'zod';

// Define Zod schemas for validation
export const RunSchema = z.object({
  id: z.string(),
  status: z.string(),
  trigger: z.string(),
  startedAt: z.string().optional(),
  endedAt: z.string().optional(),
  durationMs: z.number().optional(),
  createdAt: z.string(),
  stepsTotal: z.number().optional(),
  stepsPassed: z.number().optional(),
  stepsFailed: z.number().optional(),
  testVersionId: z.number().optional(),
  testSlug: z.string().optional(),
  testName: z.string().optional(),
  devtoolsUrl: z.string().optional()
});

export const RunStepSchema = z.object({
  id: z.string(),
  runId: z.string(),
  order: z.number(),
  status: z.string(),
  type: z.string(),
  name: z.string(),
  startedAt: z.string().optional(),
  endedAt: z.string().optional(),
  durationMs: z.number().optional(),
  screenshotUrl: z.string().optional(),
  logs: z.array(z.string()).optional(),
  error: z.string().optional()
});

export const RunCreateSchema = z.object({
  test_id: z.number(), // Change from string to number
  environment_id: z.string().optional()
});

// Export TypeScript types derived from Zod schemas
export type Run = z.infer<typeof RunSchema>;
export type RunStep = z.infer<typeof RunStepSchema>;
export type RunCreate = z.infer<typeof RunCreateSchema>;

// Additional types
export interface TestRunDetails {
  id: string;
  status: string;
  test: {
    id: number;
    name: string;
    slug: string;
  };
  steps: RunStep[];
  logs: string[];
  startedAt?: string;
  endedAt?: string;
  durationMs?: number;
  trigger: string;
  environment?: {
    id: string;
    name: string;
  };
  error?: string;
  screenshots: {
    [stepId: string]: string;
  };
  network?: {
    requests: any[];
    responses: any[];
  };
}
