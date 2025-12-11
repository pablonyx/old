import { StepDraft } from '../context/DraftSteps';

export enum RecordingStepStatus {
  PENDING = 'pending',       // Just created, might be merged/modified
  STREAMING = 'streaming',   // Actively receiving updates (e.g., typing)
  CONFIRMING = 'confirming', // In confirmation delay period
  CONFIRMED = 'confirmed',   // Final, ready to be saved
  MERGED = 'merged'         // Was merged into another step
}

export interface RecordingStep extends StepDraft {
  recordingStatus: RecordingStepStatus;
  recordingMetadata: {
    createdAt: number;
    lastUpdatedAt: number;
    sourceEventIds: string[];  // Track which events created this step
    mergedIntoId?: string;     // If merged, which step it merged into
    confirmAt?: number;        // Timestamp when this should be confirmed
    streamingField?: string;   // Which field is being streamed (e.g., 'value' for TYPE)
  };
}

export interface RecordingAction {
  type: 'create_step' | 'update_step' | 'merge_steps';
  step_id?: string;
  merge_from?: string;
  merge_into?: string;
  wait_for_merge?: boolean;
}

export interface FieldUpdate {
  field: string;    // e.g., 'payload.value'
  value: any;       // New value
  operation: 'set' | 'append' | 'increment';
}
