import { z } from 'zod';

// Recording and monitoring messages

export const StartScreencastSchema = z.object({
  type: z.literal('runner.startScreencast'),
  format: z.enum(['jpeg', 'png', 'webp']).optional(),
  quality: z.number().min(0).max(100).optional(),
  maxWidth: z.number().optional(),
  maxHeight: z.number().optional(),
});

export const StopScreencastSchema = z.object({
  type: z.literal('runner.stopScreencast'),
});

export const ScreencastFrameSchema = z.object({
  type: z.literal('runner.screencastFrame'),
  data: z.string(), // base64
  metadata: z.object({
    width: z.number(),
    height: z.number(),
    scale: z.number(),
  }),
  timestamp: z.number(),
});

export const CaptureScreenshotSchema = z.object({
  type: z.literal('runner.captureScreenshot'),
  fullPage: z.boolean().optional(),
  selector: z.string().optional(),
  format: z.enum(['jpeg', 'png', 'webp']).optional(),
  quality: z.number().min(0).max(100).optional(),
});

export const ScreenshotCapturedSchema = z.object({
  type: z.literal('runner.screenshotCaptured'),
  data: z.string(), // base64
  mimeType: z.string(),
});

export const GetDomSnapshotSchema = z.object({
  type: z.literal('runner.getDomSnapshot'),
});

export const DomSnapshotSchema = z.object({
  type: z.literal('runner.domSnapshot'),
  html: z.string(),
  url: z.string(),
  timestamp: z.number(),
});

export const ConsoleMessageSchema = z.object({
  type: z.literal('runner.consoleMessage'),
  level: z.enum(['log', 'info', 'warn', 'error', 'debug']),
  text: z.string(),
  args: z.array(z.any()).optional(),
  timestamp: z.number(),
});

export const NetworkEventSchema = z.object({
  type: z.literal('runner.networkEvent'),
  eventType: z.enum(['request', 'response', 'failed']),
  requestId: z.string(),
  url: z.string(),
  method: z.string().optional(),
  status: z.number().optional(),
  headers: z.record(z.string()).optional(),
  timestamp: z.number(),
});

// Type exports
export type StartScreencast = z.infer<typeof StartScreencastSchema>;
export type StopScreencast = z.infer<typeof StopScreencastSchema>;
export type ScreencastFrame = z.infer<typeof ScreencastFrameSchema>;
export type CaptureScreenshot = z.infer<typeof CaptureScreenshotSchema>;
export type ScreenshotCaptured = z.infer<typeof ScreenshotCapturedSchema>;
export type GetDomSnapshot = z.infer<typeof GetDomSnapshotSchema>;
export type DomSnapshot = z.infer<typeof DomSnapshotSchema>;
export type ConsoleMessage = z.infer<typeof ConsoleMessageSchema>;
export type NetworkEvent = z.infer<typeof NetworkEventSchema>;
