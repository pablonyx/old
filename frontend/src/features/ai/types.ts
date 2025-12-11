// Re-export types from api.ts
export type { DraftTest, TestGenerationRequest, TestGenerationResponse } from './api';

// Define the enum separately as it's used in the UI
export enum DraftTestStatus {
  PENDING = 'pending',
  GENERATING = 'generating',
  WAITING_CLARIFICATION = 'waiting_clarification',
  COMPLETED = 'completed',
  FAILED = 'failed',
  PROMOTED = 'promoted',
}