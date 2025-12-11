import { z } from 'zod';

// Step execution messages

export const ExecuteStepSchema = z.object({
  type: z.literal('runner.executeStep'),
  id: z.string(), // Action ID for tracking
  step: z.object({
    type: z.string(),
    payload: z.any(), // Step-specific payload
    description: z.string().optional(),
  }),
});

export const StepResultSchema = z.object({
  type: z.literal('runner.stepResult'),
  actionId: z.string(), // Matches ExecuteStep.id
  status: z.enum(['passed', 'failed', 'error', 'skipped']),
  error: z.string().optional(),
  errorDetails: z.object({
    type: z.string(),
    message: z.string(),
    url: z.string().optional(),
    selector: z.string().optional(),
    screenshot: z.string().optional(), // base64
  }).optional(),
  storedVars: z.record(z.any()).optional(),
  timing: z.object({
    start: z.number(),
    end: z.number(),
  }).optional(),
});

export const ValidateSelectorSchema = z.object({
  type: z.literal('runner.validateSelector'),
  selector: z.string(),
});

export const SelectorValidationSchema = z.object({
  type: z.literal('runner.selectorValidation'),
  selector: z.string(),
  valid: z.boolean(),
  count: z.number(),
  elements: z.array(z.object({
    tagName: z.string(),
    text: z.string().optional(),
    attributes: z.record(z.string()),
  })).optional(),
});

export const HighlightElementSchema = z.object({
  type: z.literal('runner.highlightElement'),
  selector: z.string(),
  duration: z.number().optional(),
  color: z.string().optional(),
});

// Type exports
export type ExecuteStep = z.infer<typeof ExecuteStepSchema>;
export type StepResult = z.infer<typeof StepResultSchema>;
export type ValidateSelector = z.infer<typeof ValidateSelectorSchema>;
export type SelectorValidation = z.infer<typeof SelectorValidationSchema>;
export type HighlightElement = z.infer<typeof HighlightElementSchema>;
