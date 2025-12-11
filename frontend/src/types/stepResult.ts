// Extended StepResult type with NL fields
import { StepResultRead } from '@/generated';

export interface StepResultWithNL extends StepResultRead {
  agent_reasoning?: string | null;
  is_nl_generated?: boolean;
  iteration_number?: number | null;
  error_details?: Record<string, any> | null;
}
