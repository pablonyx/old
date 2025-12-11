/**
 * Types for real-time test execution monitoring.
 * These types mirror the backend events and state for both regular and NL tests.
 */

import type { ExecutionState, StepExecutionState } from '@/generated';

export enum ExecutionEventType {
  EXECUTION_STARTED = 'execution_started',
  STEP_STARTED = 'step_started',
  STEP_COMMAND = 'step_command',
  STEP_COMPLETED = 'step_completed',
  EXECUTION_COMPLETED = 'execution_completed'
}

// Re-export the generated types for convenience
export type { ExecutionState, StepExecutionState };

// Event interfaces
export interface ExecutionStartedEvent {
  event: ExecutionEventType.EXECUTION_STARTED;
  run_id: string;
  total_steps: number;
  test_name: string;
  execution_mode?: 'regular' | 'natural_language';
  timestamp: string;
}

export interface StepStartedEvent {
  event: ExecutionEventType.STEP_STARTED;
  run_id: string;
  step_index: number;
  step_id: string;
  step_type: string;
  description: string;
  timestamp: string;
}

export interface StepCommandEvent {
  event: ExecutionEventType.STEP_COMMAND;
  run_id: string;
  step_id: string;
  command_id: string;
  command_type: string;
  target?: string;
  value?: string;
  status: 'sent' | 'executing' | 'completed' | 'failed';
  error?: string;
  timestamp: string;
}

export interface StepCompletedEvent {
  event: ExecutionEventType.STEP_COMPLETED;
  run_id: string;
  step_index: number;
  step_id: string;
  status: 'passed' | 'failed';
  duration_ms: number;
  error?: string;
  timestamp: string;
}

export interface ExecutionCompletedEvent {
  event: ExecutionEventType.EXECUTION_COMPLETED;
  run_id: string;
  status: 'completed' | 'failed';
  total_duration_ms: number;
  passed_steps: number;
  failed_steps: number;
  timestamp: string;
}

export type ExecutionEvent =
  | ExecutionStartedEvent
  | StepStartedEvent
  | StepCommandEvent
  | StepCompletedEvent
  | ExecutionCompletedEvent;

// Type guards
export const isExecutionStartedEvent = (e: ExecutionEvent): e is ExecutionStartedEvent =>
  e.event === ExecutionEventType.EXECUTION_STARTED;

export const isStepStartedEvent = (e: ExecutionEvent): e is StepStartedEvent =>
  e.event === ExecutionEventType.STEP_STARTED;

export const isStepCommandEvent = (e: ExecutionEvent): e is StepCommandEvent =>
  e.event === ExecutionEventType.STEP_COMMAND;

export const isStepCompletedEvent = (e: ExecutionEvent): e is StepCompletedEvent =>
  e.event === ExecutionEventType.STEP_COMPLETED;

export const isExecutionCompletedEvent = (e: ExecutionEvent): e is ExecutionCompletedEvent =>
  e.event === ExecutionEventType.EXECUTION_COMPLETED;

// Helper to format event timestamps
export const formatEventTime = (timestamp: string): string => {
  const date = new Date(timestamp);
  return date.toLocaleTimeString('en-US', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    fractionalSecondDigits: 3
  });
};

// Helper to update state from event
export function updateStateFromEvent(
  state: ExecutionState | null | undefined,
  event: ExecutionEvent
): ExecutionState | null {
  if (!state) return null;

  const newState = { ...state };

  switch (event.event) {
    case ExecutionEventType.STEP_STARTED:
      newState.current_step_index = event.step_index;
      newState.steps = state.steps.map((s, i) =>
        i === event.step_index
          ? { ...s, status: 'running', started_at: new Date(event.timestamp) }
          : s
      );
      newState.updated_at = new Date(event.timestamp);
      break;

    case ExecutionEventType.STEP_COMMAND:
      newState.steps = state.steps.map(s =>
        s.step_id === event.step_id
          ? { ...s, current_command: `${event.command_type}: ${event.target || event.value || ''}` }
          : s
      );
      newState.updated_at = new Date(event.timestamp);
      break;

    case ExecutionEventType.STEP_COMPLETED:
      newState.steps = state.steps.map((s, i) =>
        i === event.step_index
          ? {
              ...s,
              status: event.status,
              completed_at: new Date(event.timestamp),
              current_command: undefined,
              error: event.error
            }
          : s
      );
      newState.updated_at = new Date(event.timestamp);
      break;

    case ExecutionEventType.EXECUTION_COMPLETED:
      newState.status = event.status;
      newState.updated_at = new Date(event.timestamp);
      break;
  }

  return newState;
}
