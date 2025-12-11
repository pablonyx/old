import { z } from 'zod';

// Define the Zod schema for StepResult
export const StepResultSchema = z.object({
  id: z.number(),
  run_id: z.string(),
  step_order: z.number(),
  status: z.enum(['passed', 'failed', 'skipped']),
  error_message: z.string().optional(),
  started_at: z.string().optional(),
  ended_at: z.string().optional(),
  duration_ms: z.number().optional(),
  created_at: z.string(),
});

// Define the Zod schema for Run
export const RunSchema = z.object({
  id: z.string(),
  test_version_id: z.number().optional(),
  test_id: z.string().optional(),
  test_name: z.string().optional(),
  suite_id: z.string().optional(),
  suite_name: z.string().optional(),
  suite_run_id: z.string().optional(),
  trigger: z.string(),
  status: z.enum(['queued', 'running', 'completed', 'failed', 'aborted']),
  started_at: z.string().optional(),
  ended_at: z.string().optional(),
  duration_ms: z.number().optional(),
  created_at: z.string(),
  steps_total: z.number().optional(),
  steps_passed: z.number().optional(),
  steps_failed: z.number().optional(),
  devtools_url: z.string().optional(),
  step_results: z.array(StepResultSchema).optional(),
});

// Define the Zod schema for SuiteRun
export const SuiteRunSchema = z.object({
  id: z.string(),
  suite_id: z.string(),
  suite_name: z.string(),
  status: z.enum(['queued', 'running', 'completed', 'failed', 'aborted']),
  started_at: z.string().optional(),
  ended_at: z.string().optional(),
  duration_ms: z.number().optional(),
  created_at: z.string(),
  runs_total: z.number().optional(),
  runs_passed: z.number().optional(),
  runs_failed: z.number().optional(),
});

// Define the Zod schema for ResultsListParams
export const ResultsListParamsSchema = z.object({
  skip: z.number().optional(),
  limit: z.number().optional(),
  testId: z.string().optional(),
  slug: z.string().optional(),
  suiteId: z.string().optional(),
  status: z.string().optional(),
  trigger: z.string().optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  testVersionId: z.string().optional(),
});

// Export TypeScript types from schemas
export type StepResult = z.infer<typeof StepResultSchema>;
export type Run = z.infer<typeof RunSchema>;
export type SuiteRun = z.infer<typeof SuiteRunSchema>;
export type ResultsListParams = z.infer<typeof ResultsListParamsSchema>;
