import { z } from 'zod';
import type { WorkerMetadata } from '@/generated';

// Define Zod schemas for the workers feature
export const workersSchema = z.object({
  id: z.number(),
  name: z.string(),
  // Add more fields as needed
});

export type Workers = z.infer<typeof workersSchema>;

// This schema can be used for validating worker forms if needed in the future
export const WorkerSessionSchema = z.object({
  sessionId: z.string().min(1, 'Session ID is required'),
});

export type WorkerSessionForm = z.infer<typeof WorkerSessionSchema>;

// Type assertions to ensure our schemas are compatible with the generated types
type WorkerSessionIdCheck = WorkerSessionForm['sessionId'] extends WorkerMetadata['sessionId'] ? true : never;
// We're keeping this assignment but ignoring the lint warning with a comment
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const _sessionIdTypeCheck: WorkerSessionIdCheck = true;
