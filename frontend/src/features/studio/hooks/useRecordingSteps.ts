import { useEffect, useReducer, useMemo, useCallback } from 'react';
import { recordingStepsReducer, initialRecordingStepsState } from '../reducers/recordingStepsReducer';
import { RecordingStepEvent } from '../models/RecordingStepEvents';
import { RecordingStep, RecordingStepStatus } from '../models/RecordingStep';

export function useRecordingSteps(wsRef: React.RefObject<WebSocket | null>) {
  const [state, dispatch] = useReducer(recordingStepsReducer, initialRecordingStepsState);

  // Convert Map to array for rendering
  const recordingSteps = useMemo(() => {
    return Array.from(state.steps.values())
      .filter(step => step.recordingStatus !== RecordingStepStatus.MERGED)
      .sort((a, b) => a.recordingMetadata.createdAt - b.recordingMetadata.createdAt);
  }, [state.steps]);

  // Get steps by status
  const pendingSteps = useMemo(() => {
    return recordingSteps.filter(step => step.recordingStatus === RecordingStepStatus.PENDING);
  }, [recordingSteps]);

  const streamingSteps = useMemo(() => {
    return recordingSteps.filter(step => step.recordingStatus === RecordingStepStatus.STREAMING);
  }, [recordingSteps]);

  const confirmedSteps = useMemo(() => {
    return recordingSteps.filter(step => step.recordingStatus === RecordingStepStatus.CONFIRMED);
  }, [recordingSteps]);

  // Handle WebSocket messages
  useEffect(() => {
    const ws = wsRef.current;
    if (!ws) return;

    const handleMessage = (event: MessageEvent) => {
      try {
        const data = JSON.parse(event.data);

        switch (data.type) {
          case 'recording.step.create':
            dispatch({
              type: 'CREATE_STEP',
              payload: data.data
            });

            // Map event IDs to step
            if (data.data.step.recordingMetadata?.sourceEventIds) {
              data.data.step.recordingMetadata.sourceEventIds.forEach((eventId: string) => {
                dispatch({
                  type: 'ADD_EVENT_MAPPING',
                  payload: { eventId, stepId: data.data.tempId }
                });
              });
            }
            break;

          case 'recording.step.update':
            dispatch({
              type: 'UPDATE_STEP',
              payload: data.data
            });
            break;

          case 'recording.step.status':
            if (data.data.newStatus === RecordingStepStatus.CONFIRMED) {
              dispatch({
                type: 'CONFIRM_STEP',
                payload: { stepId: data.data.stepId }
              });
            } else {
              dispatch({
                type: 'CHANGE_STEP_STATUS',
                payload: {
                  stepId: data.data.stepId,
                  newStatus: data.data.newStatus
                }
              });
            }
            break;

          case 'recording.step.merge':
            dispatch({
              type: 'MERGE_STEPS',
              payload: data.data
            });
            break;

          case 'recording.step.batch':
            // Process batch events sequentially
            data.data.events.forEach((batchEvent: RecordingStepEvent) => {
              handleMessage(new MessageEvent('message', { data: JSON.stringify(batchEvent) }));
            });
            break;
        }
      } catch (error) {
        console.error('Error processing recording step event:', error);
      }
    };

    ws.addEventListener('message', handleMessage);

    return () => {
      ws.removeEventListener('message', handleMessage);
    };
  }, [wsRef]);

  // Clear recording steps
  const clearRecordingSteps = useCallback(() => {
    dispatch({ type: 'CLEAR_RECORDING_STEPS' });
  }, []);

  // Get step by ID
  const getStepById = useCallback((stepId: string): RecordingStep | undefined => {
    return state.steps.get(stepId);
  }, [state.steps]);

  // Get step by event ID
  const getStepByEventId = useCallback((eventId: string): RecordingStep | undefined => {
    const stepId = state.eventToStepMap.get(eventId);
    return stepId ? state.steps.get(stepId) : undefined;
  }, [state.eventToStepMap, state.steps]);

  // Set up confirmation timers
  useEffect(() => {
    const timers: NodeJS.Timeout[] = [];

    state.confirmationQueue.forEach(stepId => {
      const step = state.steps.get(stepId);
      if (step && step.recordingMetadata.confirmAt) {
        const delay = step.recordingMetadata.confirmAt - Date.now();
        if (delay > 0) {
          const timer = setTimeout(() => {
            dispatch({
              type: 'CONFIRM_STEP',
              payload: { stepId }
            });
          }, delay);
          timers.push(timer);
        }
      }
    });

    return () => {
      timers.forEach(timer => clearTimeout(timer));
    };
  }, [state.confirmationQueue, state.steps]);

  return {
    recordingSteps,
    pendingSteps,
    streamingSteps,
    confirmedSteps,
    state,
    clearRecordingSteps,
    getStepById,
    getStepByEventId,
    dispatch
  };
}
