/**
 * TypeScript types for recording feature
 */

// Recording event types that match backend RecordingEventType enum
export enum RecordingEventType {
  CLICK = 'click',
  TYPE = 'type',
  SELECT = 'select',
  NAVIGATION = 'navigation',
  SUBMIT = 'submit',
  FOCUS = 'focus',
  BLUR = 'blur',
  SCROLL = 'scroll',
  HOVER = 'hover'
}

// Recording step status that matches backend RecordingStepStatus enum
export enum RecordingStepStatus {
  PENDING = 'pending',
  STREAMING = 'streaming',
  CONFIRMING = 'confirming',
  CONFIRMED = 'confirmed',
  MERGED = 'merged'
}

// Recording step types that match backend RecordingStepType enum
export enum RecordingStepType {
  CLICK = 'CLICK',
  TYPE = 'TYPE',
  SELECT = 'SELECT',
  NAVIGATE = 'NAVIGATE',
  WAIT_FOR_URL = 'WAIT_FOR_URL',
  SCROLL = 'SCROLL',
  HOVER = 'HOVER'
}

// Element target information
export interface ElementTarget {
  selector?: string;
  tagName: string;
  text?: string;
  attributes: Record<string, string>;
  description?: string;
}

// Recording event from browser
export interface RecordingEvent {
  type: RecordingEventType;
  timestamp: number;
  target: ElementTarget;
  data?: Record<string, any>;
  event_id?: string;
}

// Recording step created from events
export interface RecordingStep {
  id: string;
  type: RecordingStepType;
  status: RecordingStepStatus;
  payload: Record<string, any>;
  source_events: string[];
  created_at: string;
  confirmed_at?: string;
}

// WebSocket event for step updates
export interface RecordingStepEvent {
  type: string; // 'recording.step.create', 'recording.step.update', etc.
  data: Record<string, any>;
}

// WebSocket messages
export interface StartRecordingMessage {
  type: 'start_recording';
  session_id: string;
}

export interface StopRecordingMessage {
  type: 'stop_recording';
  session_id: string;
}

export interface ProcessRecordingEventMessage {
  type: 'process_recording_event';
  event: RecordingEvent;
}

// Recording session info
export interface RecordingSession {
  session_id: string;
  studio_session_id: string;
  started_at: string;
  ended_at?: string;
  event_count: number;
  step_count: number;
}
