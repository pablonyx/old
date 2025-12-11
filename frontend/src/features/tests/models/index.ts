import { z } from 'zod';

// Define the Zod schema for Test
export const TestSchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  description: z.string().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
  tags: z.array(z.string()),
  status: z.enum(['success', 'failed', 'flaky', 'not_run']),
  lastRunId: z.string().optional(),
  lastRunAt: z.string().optional(),
  duration: z.string().optional(),
  successRate: z.string().optional(),
  createdBy: z.string().optional(),
  runCount: z.number().optional(),
  first_saved_at: z.string().nullable().optional(),
  has_draft: z.boolean().optional(),
  base_url: z.object({
    id: z.number(),
    url: z.string(),
    organization_id: z.number(),
    created_at: z.string()
  }).nullable().optional(),
  scenario_table_enabled: z.boolean().optional(),
  scenario_count: z.number().optional(),
});

// Define the Zod schema for TestList request params
export const TestListParamsSchema = z.object({
  skip: z.number().optional(),
  limit: z.number().optional(),
  tag: z.string().optional(),
  search: z.string().optional(),
});

// Define the Zod schema for TestCreate
export const TestCreateSchema = z.object({
  name: z.string().min(1, "Test name is required"),
  description: z.string().optional(),
  tags: z.array(z.string()).optional(),
});

// Define the Zod schema for TestUpdate
export const TestUpdateSchema = z.object({
  name: z.string().optional(),
  description: z.string().optional(),
  tags: z.array(z.string()).optional(),
});

// Export TypeScript types from schemas
export type Test = z.infer<typeof TestSchema>;
export type TestListParams = z.infer<typeof TestListParamsSchema>;
export type TestCreate = z.infer<typeof TestCreateSchema>;
export type TestUpdate = z.infer<typeof TestUpdateSchema>;

// Types for filtering test views
export interface FilterState {
  status: string[];
  tags: string[];
}

// TestDetail interface for the test detail page
export interface TestDetail {
  id: string;
  slug: string;
  name: string;
  description?: string;
  default_tags?: string[];
  created_at: string;
  runCount?: number;
}
