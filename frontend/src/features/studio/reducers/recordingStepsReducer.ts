import { RecordingStep, RecordingStepStatus, FieldUpdate } from '../models/RecordingStep';

interface RecordingStepsState {
  steps: Map<string, RecordingStep>;
  eventToStepMap: Map<string, string>;  // event ID -> step ID
  confirmationQueue: string[];          // Steps waiting to be confirmed
}

export type RecordingStepAction =
  | { type: 'CREATE_STEP'; payload: { step: RecordingStep; tempId: string } }
  | { type: 'UPDATE_STEP'; payload: { stepId: string; updates: FieldUpdate[] } }
  | { type: 'CONFIRM_STEP'; payload: { stepId: string } }
  | { type: 'MERGE_STEPS'; payload: { fromId: string; intoId: string } }
  | { type: 'CHANGE_STEP_STATUS'; payload: { stepId: string; newStatus: RecordingStepStatus } }
  | { type: 'CLEAR_RECORDING_STEPS' }
  | { type: 'ADD_EVENT_MAPPING'; payload: { eventId: string; stepId: string } };

export const initialRecordingStepsState: RecordingStepsState = {
  steps: new Map(),
  eventToStepMap: new Map(),
  confirmationQueue: []
};

export function recordingStepsReducer(
  state: RecordingStepsState,
  action: RecordingStepAction
): RecordingStepsState {
  switch (action.type) {
    case 'CREATE_STEP': {
      const { step, tempId } = action.payload;
      const newSteps = new Map(state.steps);

      newSteps.set(tempId, {
        ...step,
        recordingStatus: RecordingStepStatus.PENDING,
        recordingMetadata: {
          ...step.recordingMetadata,
          createdAt: step.recordingMetadata?.createdAt || Date.now(),
          lastUpdatedAt: step.recordingMetadata?.lastUpdatedAt || Date.now(),
          sourceEventIds: step.recordingMetadata?.sourceEventIds || []
        }
      });

      return {
        ...state,
        steps: newSteps
      };
    }

    case 'UPDATE_STEP': {
      const { stepId, updates } = action.payload;
      const existingStep = state.steps.get(stepId);
      if (!existingStep) return state;

      // Apply updates using immutable update pattern
      let updatedStep = { ...existingStep };

      for (const update of updates) {
        updatedStep = applyFieldUpdate(updatedStep, update);
      }

      // Update metadata
      updatedStep.recordingMetadata = {
        ...updatedStep.recordingMetadata,
        lastUpdatedAt: Date.now()
      };

      // If actively being updated, set to streaming
      if (updatedStep.recordingStatus === RecordingStepStatus.PENDING) {
        updatedStep.recordingStatus = RecordingStepStatus.STREAMING;
      }

      const newSteps = new Map(state.steps);
      newSteps.set(stepId, updatedStep);

      return {
        ...state,
        steps: newSteps
      };
    }

    case 'CONFIRM_STEP': {
      const { stepId } = action.payload;
      const step = state.steps.get(stepId);
      if (!step) return state;

      const newSteps = new Map(state.steps);
      newSteps.set(stepId, {
        ...step,
        recordingStatus: RecordingStepStatus.CONFIRMED
      });

      return {
        ...state,
        steps: newSteps,
        confirmationQueue: state.confirmationQueue.filter(id => id !== stepId)
      };
    }

    case 'MERGE_STEPS': {
      const { fromId, intoId } = action.payload;
      const fromStep = state.steps.get(fromId);
      const intoStep = state.steps.get(intoId);

      if (!fromStep || !intoStep) return state;

      // Mark the merged step
      const newSteps = new Map(state.steps);
      newSteps.set(fromId, {
        ...fromStep,
        recordingStatus: RecordingStepStatus.MERGED,
        recordingMetadata: {
          ...fromStep.recordingMetadata,
          mergedIntoId: intoId
        }
      });

      // Update event mappings
      const newEventMap = new Map(state.eventToStepMap);
      fromStep.recordingMetadata.sourceEventIds.forEach(eventId => {
        newEventMap.set(eventId, intoId);
      });

      return {
        ...state,
        steps: newSteps,
        eventToStepMap: newEventMap
      };
    }

    case 'CHANGE_STEP_STATUS': {
      const { stepId, newStatus } = action.payload;
      const step = state.steps.get(stepId);
      if (!step) return state;

      const newSteps = new Map(state.steps);
      newSteps.set(stepId, {
        ...step,
        recordingStatus: newStatus
      });

      let newConfirmationQueue = [...state.confirmationQueue];

      if (newStatus === RecordingStepStatus.CONFIRMING && !newConfirmationQueue.includes(stepId)) {
        newConfirmationQueue.push(stepId);
      } else if (newStatus === RecordingStepStatus.CONFIRMED) {
        newConfirmationQueue = newConfirmationQueue.filter(id => id !== stepId);
      }

      return {
        ...state,
        steps: newSteps,
        confirmationQueue: newConfirmationQueue
      };
    }

    case 'ADD_EVENT_MAPPING': {
      const { eventId, stepId } = action.payload;
      const newEventMap = new Map(state.eventToStepMap);
      newEventMap.set(eventId, stepId);

      return {
        ...state,
        eventToStepMap: newEventMap
      };
    }

    case 'CLEAR_RECORDING_STEPS': {
      return initialRecordingStepsState;
    }

    default:
      return state;
  }
}

// Helper function to apply field updates
function applyFieldUpdate(obj: any, update: FieldUpdate): any {
  const { field, value, operation } = update;
  const path = field.split('.');

  // Deep clone the object
  const result = JSON.parse(JSON.stringify(obj));
  let current = result;

  // Navigate to the field
  for (let i = 0; i < path.length - 1; i++) {
    if (!current[path[i]]) {
      current[path[i]] = {};
    }
    current = current[path[i]];
  }

  const lastKey = path[path.length - 1];

  switch (operation) {
    case 'set':
      current[lastKey] = value;
      break;
    case 'append':
      current[lastKey] = (current[lastKey] || '') + value;
      break;
    case 'increment':
      current[lastKey] = (current[lastKey] || 0) + value;
      break;
  }

  return result;
}
