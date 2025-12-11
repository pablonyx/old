import { RecordingStep, RecordingStepStatus } from './RecordingStep';

// Base event type
export type RecordingStepEvent =
  | StepCreateEvent
  | StepUpdateEvent
  | StepStatusChangeEvent
  | StepMergeEvent
  | StepBatchEvent;

export interface StepCreateEvent {
  type: 'recording.step.create';
  data: {
    step: RecordingStep;
    tempId: string;  // Temporary ID until confirmed
  };
}

export interface StepUpdateEvent {
  type: 'recording.step.update';
  data: {
    stepId: string;
    updates: {
      field: string;    // e.g., 'payload.value'
      value: any;       // New value
      operation: 'set' | 'append' | 'increment';
    }[];
    metadata?: {
      lastEventId: string;
      timestamp: number;
    };
  };
}

export interface StepStatusChangeEvent {
  type: 'recording.step.status';
  data: {
    stepId: string;
    oldStatus: RecordingStepStatus;
    newStatus: RecordingStepStatus;
    reason?: string;
  };
}

export interface StepMergeEvent {
  type: 'recording.step.merge';
  data: {
    fromId: string;
    intoId: string;
    mergedFields?: string[];  // Which fields were merged
  };
}

export interface StepBatchEvent {
  type: 'recording.step.batch';
  data: {
    events: RecordingStepEvent[];
  };
}
