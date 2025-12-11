/**
 * Natural Language Test Execution Event Types
 *
 * This module defines the TypeScript types for real-time streaming
 * of natural language test execution events.
 */

/**
 * Types of events emitted during NL test execution
 */
export enum NLExecutionEventType {
  // Lifecycle events
  EXECUTION_STARTED = 'nl_execution_started',
  EXECUTION_COMPLETED = 'nl_execution_completed',

  // Agent reasoning events
  AGENT_THINKING = 'nl_agent_thinking',
  AGENT_ITERATION_START = 'nl_agent_iteration_start',

  // Tool events
  TOOL_CALL = 'nl_tool_call',
  TOOL_RESULT = 'nl_tool_result',

  // Step events
  STEP_CREATED = 'nl_step_created',
  STEP_COMPLETED = 'nl_step_completed',

  // Error events
  EXECUTION_ERROR = 'nl_execution_error',
}

/**
 * Base interface for all NL execution events
 */
interface NLExecutionBaseEvent {
  event: NLExecutionEventType;
  run_id: string;
  timestamp: string; // ISO 8601 format
}

/**
 * Event emitted when NL test execution starts
 */
export interface NLExecutionStartedEvent extends NLExecutionBaseEvent {
  event: NLExecutionEventType.EXECUTION_STARTED;
  test_id: number;
  test_description: string;
  base_url?: string;
}

/**
 * Event emitted when NL test execution completes
 */
export interface NLExecutionCompletedEvent extends NLExecutionBaseEvent {
  event: NLExecutionEventType.EXECUTION_COMPLETED;
  success: boolean;
  summary: string;
  error?: string;
  total_steps: number;
  duration_ms: number;
}

/**
 * Event emitted when agent is reasoning/thinking
 */
export interface NLAgentThinkingEvent extends NLExecutionBaseEvent {
  event: NLExecutionEventType.AGENT_THINKING;
  iteration: number;
  reasoning_text: string;
  is_planning: boolean;
}

/**
 * Event emitted when agent starts a new iteration
 */
export interface NLAgentIterationStartEvent extends NLExecutionBaseEvent {
  event: NLExecutionEventType.AGENT_ITERATION_START;
  iteration: number;
  max_iterations: number;
}

/**
 * Event emitted when agent calls a tool
 */
export interface NLToolCallEvent extends NLExecutionBaseEvent {
  event: NLExecutionEventType.TOOL_CALL;
  tool_name: string;
  tool_category: 'exploration' | 'test_step';
  tool_input: Record<string, any>;
  description: string; // Human-readable description
}

/**
 * Event emitted when tool execution completes
 */
export interface NLToolResultEvent extends NLExecutionBaseEvent {
  event: NLExecutionEventType.TOOL_RESULT;
  tool_name: string;
  success: boolean;
  result: Record<string, any>;
  error?: string;
  duration_ms: number;
}

/**
 * Event emitted when a new test step is created
 */
export interface NLStepCreatedEvent extends NLExecutionBaseEvent {
  event: NLExecutionEventType.STEP_CREATED;
  step_id: string;
  step_type: string;
  step_data: Record<string, any>;
  agent_reasoning: string;
  iteration: number;
  order: number; // Order in the test sequence
}

/**
 * Event emitted when a step execution completes
 */
export interface NLStepCompletedEvent extends NLExecutionBaseEvent {
  event: NLExecutionEventType.STEP_COMPLETED;
  step_id: string;
  status: 'passed' | 'failed' | 'skipped';
  error?: string;
  duration_ms: number;
}

/**
 * Event emitted when an error occurs during execution
 */
export interface NLExecutionErrorEvent extends NLExecutionBaseEvent {
  event: NLExecutionEventType.EXECUTION_ERROR;
  error_type: string;
  error_message: string;
  details?: Record<string, any>;
  recoverable: boolean;
}

/**
 * Union type for all NL execution events
 */
export type NLExecutionEvent =
  | NLExecutionStartedEvent
  | NLExecutionCompletedEvent
  | NLAgentThinkingEvent
  | NLAgentIterationStartEvent
  | NLToolCallEvent
  | NLToolResultEvent
  | NLStepCreatedEvent
  | NLStepCompletedEvent
  | NLExecutionErrorEvent;

/**
 * Type guard functions for each event type
 */
export const isExecutionStartedEvent = (event: NLExecutionEvent): event is NLExecutionStartedEvent =>
  event.event === NLExecutionEventType.EXECUTION_STARTED;

export const isExecutionCompletedEvent = (event: NLExecutionEvent): event is NLExecutionCompletedEvent =>
  event.event === NLExecutionEventType.EXECUTION_COMPLETED;

export const isAgentThinkingEvent = (event: NLExecutionEvent): event is NLAgentThinkingEvent =>
  event.event === NLExecutionEventType.AGENT_THINKING;

export const isAgentIterationStartEvent = (event: NLExecutionEvent): event is NLAgentIterationStartEvent =>
  event.event === NLExecutionEventType.AGENT_ITERATION_START;

export const isToolCallEvent = (event: NLExecutionEvent): event is NLToolCallEvent =>
  event.event === NLExecutionEventType.TOOL_CALL;

export const isToolResultEvent = (event: NLExecutionEvent): event is NLToolResultEvent =>
  event.event === NLExecutionEventType.TOOL_RESULT;

export const isStepCreatedEvent = (event: NLExecutionEvent): event is NLStepCreatedEvent =>
  event.event === NLExecutionEventType.STEP_CREATED;

export const isStepCompletedEvent = (event: NLExecutionEvent): event is NLStepCompletedEvent =>
  event.event === NLExecutionEventType.STEP_COMPLETED;

export const isExecutionErrorEvent = (event: NLExecutionEvent): event is NLExecutionErrorEvent =>
  event.event === NLExecutionEventType.EXECUTION_ERROR;

/**
 * Helper to get human-readable tool action description
 */
export function getToolActionDescription(event: NLToolCallEvent): string {
  const icons: Record<string, string> = {
    'exploration.navigate': '🌐',
    'exploration.click': '🖱️',
    'exploration.type': '⌨️',
    'exploration.get_page_info': '📄',
    'exploration.screenshot': '📸',
    'test_step.navigate': '🔗',
    'test_step.click': '👆',
    'test_step.type': '✍️',
    'test_step.ai_assertion': '🤖',
  };

  const icon = icons[event.tool_name] || '🛠️';
  return `${icon} ${event.description}`;
}

/**
 * Helper to format event timestamp
 */
export function formatEventTime(timestamp: string): string {
  const date = new Date(timestamp);
  return date.toLocaleTimeString('en-US', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    fractionalSecondDigits: 3,
  });
}
