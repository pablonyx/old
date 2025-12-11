/**
 * Type definitions for AI reasoning events in the Studio
 * These events are emitted by AI-powered steps during execution
 */

export interface AISubstepBase {
  id: string;
  stepId: string;
  timestamp: string;
}

export interface ThinkingSubstep extends AISubstepBase {
  type: 'thinking';
  content: string;
}

export interface AnalyzingSubstep extends AISubstepBase {
  type: 'analyzing';
  content: string;
}

export interface ActionSubstep extends AISubstepBase {
  type: 'action';
  verb: string;
  description: string;
  selector?: string;
  value?: string;
  success?: boolean;
  error?: string;
}

export interface ResultSubstep extends AISubstepBase {
  type: 'result';
  success?: boolean;  // Made optional since it might be in metadata
  message?: string;   // Made optional since it might be called 'content'
  content?: string;   // Alternative field name for message
  error?: string;
  status?: string;    // Status field like 'completed'
  metadata?: {        // Metadata containing additional fields
    success?: boolean;
    error?: string | null;
    actions_count?: number;
  };
}

export interface ToolCallSubstep extends AISubstepBase {
  type: 'tool_call';
  content: string;
  tool?: string;
  args?: any;
  verb?: string;
  metadata?: {
    icon?: string;
    tool_name?: string;
    is_exploration?: boolean;
    is_test_step?: boolean;
    step_number?: number;
  };
}

export interface ToolResultSubstep extends AISubstepBase {
  type: 'tool_result';
  content: string;
  verb?: string;
  metadata?: {
    icon?: string;
    status?: string;
    is_exploration?: boolean;
    is_test_step?: boolean;
    update_parent?: boolean;
  };
}

export interface ReasoningSubstep extends AISubstepBase {
  type: 'reasoning';
  content: string;
  verb?: string;
  metadata?: {
    icon?: string;
    iteration?: number;
    duration?: string;
  };
}

export interface TextSubstep extends AISubstepBase {
  type: 'text';
  content: string;
  verb?: string;
  metadata?: {
    icon?: string;
    is_reasoning?: boolean;
  };
}

export type AISubstep = ThinkingSubstep | AnalyzingSubstep | ActionSubstep | ResultSubstep | ToolCallSubstep | ToolResultSubstep | ReasoningSubstep | TextSubstep;

/**
 * AI Wait Status event for WAIT steps with AI evaluation
 */
export interface AIWaitStatus {
  event: 'ai_wait_status';
  stepId: string;
  phase: 'evaluating' | 'thinking' | 'decided';
  content: string;
  decision?: 'continue' | 'retry' | 'timeout';
  reason?: string;
  iteration?: number;
  timestamp: string;
}

/**
 * AI Substep event for AI_NL steps
 */
export interface AISubstepEvent {
  event: 'ai_substep';
  stepId: string;
  substep: AISubstep;
}

/**
 * Union type for all AI reasoning events
 */
export type AIReasoningEvent = AIWaitStatus | AISubstepEvent;

/**
 * Helper to check if an event is an AI reasoning event
 */
export function isAIReasoningEvent(event: any): event is AIReasoningEvent {
  // Handle both formats for backward compatibility
  // New format: event.event === 'ai_substep'
  // Old format: event.type === 'ai_substep'
  return (event?.event === 'ai_substep' || event?.type === 'ai_substep') ||
         event?.event === 'ai_wait_status';
}

/**
 * Convert AI reasoning event to a log entry
 */
export function aiEventToLogEntry(event: AIReasoningEvent): {
  ts: string;
  level: 'ai';
  message: string;
  data: AIReasoningEvent;
} {
  let message = '';
  let timestamp = '';

  if (event.event === 'ai_substep') {
    const substep = event.substep;
    timestamp = substep.timestamp;
    switch (substep.type) {
      case 'thinking':
        message = substep.content || '(no content)';
        break;
      case 'analyzing':
        message = substep.content || '(no content)';
        break;
      case 'action':
        message = `${substep.verb}: ${substep.description || ''}`;
        break;
      case 'result':
        // Check for success in both direct field and metadata
        const isSuccess = substep.success || (substep as any).metadata?.success;
        message = `${isSuccess ? '✓' : '✗'} ${substep.message || (substep as any).content || ''}`;
        break;
      case 'tool_call':
        message = substep.content || '';
        break;
      case 'tool_result':
        // Tool results often have empty content, use the verb or status
        if ('metadata' in substep && substep.metadata?.status) {
          message = `Tool result: ${substep.metadata.status}`;
        } else {
          message = substep.content || 'Tool completed';
        }
        break;
      case 'reasoning':
        message = substep.content || '';
        break;
      case 'text':
        message = substep.content || '';
        break;
      default:
        // For any unknown types, try to extract content
        message = (substep as any).content || '';
        break;
    }
  } else if (event.event === 'ai_wait_status') {
    timestamp = event.timestamp;
    switch (event.phase) {
      case 'evaluating':
        message = `Evaluating: ${event.content}`;
        break;
      case 'thinking':
        message = `Thinking: ${event.content}`;
        break;
      case 'decided':
        message = `Decision: ${event.decision} - ${event.reason || event.content}`;
        break;
    }
  }

  // Handle both Unix timestamps (numbers) and ISO strings
  let formattedTimestamp = timestamp || new Date().toISOString();
  if (typeof formattedTimestamp === 'number') {
    formattedTimestamp = new Date(formattedTimestamp).toISOString();
  }

  return {
    ts: formattedTimestamp,
    level: 'ai' as const,
    message,
    data: event
  };
}
