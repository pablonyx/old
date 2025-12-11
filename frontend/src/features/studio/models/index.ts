import { z } from 'zod';
import { StepDraft } from '../context/DraftSteps';
import { StepType } from '@/generated';

// Zod schema for Studio form validation
export const TestFormSchema = z.object({
  name: z.string().min(1, "Test name is required"),
  description: z.string().optional(),
  test_slug: z.string().optional(),
});

export type TestFormData = z.infer<typeof TestFormSchema>;

// Export StepDraft and StepType from context for convenience
export type { StepDraft, StepType };

// Define Zod schemas for test steps
export const StepParamsSchema = z.record(z.union([z.string(), z.number(), z.boolean(), z.null()]));

export const TestStepSchema = z.object({
  id: z.string(),
  type: z.string(),
  params: StepParamsSchema.optional().default({}),
  createdAt: z.string().optional(),
  updatedAt: z.string().optional(),
});

export const TestSchema = z.object({
  id: z.string().optional(),
  name: z.string(),
  description: z.string().optional(),
  steps: z.array(TestStepSchema),
  tags: z.array(z.string()).optional(),
  createdAt: z.string().optional(),
  updatedAt: z.string().optional(),
  createdBy: z.string().optional(),
  version: z.number().optional(),
  slug: z.string().optional(),
});

// Export TypeScript types based on Zod schemas
export type StepParams = z.infer<typeof StepParamsSchema>;
export type TestStep = z.infer<typeof TestStepSchema>;
export type Test = z.infer<typeof TestSchema>;

// Export recording-related types
export { RecordingStepStatus, type RecordingStep, type RecordingAction, type FieldUpdate } from './RecordingStep';
export type { RecordingStepEvent, StepCreateEvent, StepUpdateEvent, StepStatusChangeEvent, StepMergeEvent, StepBatchEvent } from './RecordingStepEvents';

// Interface for step manipulation
export interface StepAction {
  type: 'add' | 'update' | 'delete' | 'move' | 'duplicate';
  payload: {
    id?: string;
    index?: number;
    step?: TestStep;
    targetIndex?: number;
  };
}

// Interface for test context
export interface TestContext {
  test: Test | null;
  steps: TestStep[];
  loading: boolean;
  error: string | null;
  testSlug: string | null;
  addStep: (step: Omit<TestStep, 'id'>) => void;
  updateStep: (id: string, updates: Partial<TestStep>) => void;
  deleteStep: (id: string) => void;
  moveStep: (sourceIndex: number, targetIndex: number) => void;
  duplicateStep: (id: string) => void;
  updateTest: (updates: Partial<Test>) => void;
  saveTest: () => Promise<void>;
  runTest: () => Promise<void>;
  reset: () => void;
}
