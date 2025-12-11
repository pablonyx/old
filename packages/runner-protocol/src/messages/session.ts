import { z } from 'zod';

// Session management messages

export const StartSessionSchema = z.object({
  type: z.literal('runner.startSession'),
  sessionId: z.string(),
  startUrl: z.string(),
  options: z.object({
    viewport: z.object({
      width: z.number(),
      height: z.number(),
    }).optional(),
    userAgent: z.string().optional(),
    locale: z.string().optional(),
    timezone: z.string().optional(),
    geolocation: z.object({
      latitude: z.number(),
      longitude: z.number(),
      accuracy: z.number().optional(),
    }).optional(),
  }).optional(),
});

export const SessionStartedSchema = z.object({
  type: z.literal('runner.sessionStarted'),
  sessionId: z.string(),
  success: z.boolean(),
  capabilities: z.record(z.boolean()),
  error: z.string().optional(),
});

export const EndSessionSchema = z.object({
  type: z.literal('runner.endSession'),
  sessionId: z.string(),
});

export const SessionEndedSchema = z.object({
  type: z.literal('runner.sessionEnded'),
  sessionId: z.string(),
  success: z.boolean(),
});

export const ProvisionFilesSchema = z.object({
  type: z.literal('runner.provisionFiles'),
  sessionId: z.string(),
  files: z.array(z.object({
    id: z.string(),
    filename: z.string(),
    data: z.string(), // base64
    size: z.number(),
    contentType: z.string(),
  })),
});

export const SetEnvironmentSchema = z.object({
  type: z.literal('runner.setEnvironment'),
  sessionId: z.string(),
  variables: z.record(z.string()),
});

// Type exports
export type StartSession = z.infer<typeof StartSessionSchema>;
export type SessionStarted = z.infer<typeof SessionStartedSchema>;
export type EndSession = z.infer<typeof EndSessionSchema>;
export type SessionEnded = z.infer<typeof SessionEndedSchema>;
export type ProvisionFiles = z.infer<typeof ProvisionFilesSchema>;
export type SetEnvironment = z.infer<typeof SetEnvironmentSchema>;
