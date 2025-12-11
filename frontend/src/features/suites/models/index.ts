import { z } from 'zod';
import type {
  SuiteCreate as SuiteCreateType,
  SuiteUpdate as SuiteUpdateType,
  SuiteWithInfo,
  // SuiteRunCreate as SuiteRunCreateType,
  SuiteRunListItem,
  RunListItem
} from '@/generated';

// Form validation schemas
export const SuiteFormSchema = z.object({
  name: z.string().min(1, "Suite name is required"),
  description: z.string().optional(),
  base_url_id: z.number().optional(),
  tags: z.array(z.string()).optional(),
  notifications_enabled: z.boolean().optional()
});

export const SuiteUpdateFormSchema = z.object({
  name: z.string().min(1, "Suite name is required").optional(),
  description: z.string().optional(),
  base_url_id: z.number().optional(),
  tags: z.array(z.string()).optional(),
  notifications_enabled: z.boolean().optional()
});

export const ScheduleFormSchema = z.object({
  cron: z.string().min(1, "Cron expression is required"),
  timezone: z.string().min(1, "Timezone is required")
});

export const SuiteRunFormSchema = z.object({
  environment_id: z.string().optional(),
  environment_variables: z.record(z.string()).optional()
});

// Typed forms for usage
export type SuiteForm = z.infer<typeof SuiteFormSchema>;
export type SuiteUpdateForm = z.infer<typeof SuiteUpdateFormSchema>;
export type ScheduleForm = z.infer<typeof ScheduleFormSchema>;
export type SuiteRunForm = z.infer<typeof SuiteRunFormSchema>;

// Re-export generated types for convenience
export type {
  SuiteWithInfo as Suite,
  SuiteCreateType as SuiteCreate,
  SuiteUpdateType as SuiteUpdate,
  // SuiteRunCreateType as SuiteRun Create,
  SuiteRunListItem as SuiteRunSummary,
  RunListItem as TestRunSummary
};
