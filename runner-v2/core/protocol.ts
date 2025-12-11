import { z } from "zod";

/**
 * Command payload sent from Celery to Runner v2
 * No Playwright-specific knowledge should leak into this protocol
 */
export const CommandPayloadSchema = z.object({
  id: z.string().describe("Unique identifier for this command"),
  verb: z.string().min(1).describe("Command verb (e.g., CLICK, TYPE, NAVIGATE)"),
  args: z.record(z.string(), z.unknown()).describe("Command-specific arguments"),
  targetTab: z.number().optional().default(0).describe("Target tab index (0-based)"),
  meta: z
    .object({
      userVisibleTitle: z.string().optional().describe("Human-readable step title"),
      compiledFrom: z.string().optional().describe("Original YAML step ID"),
    })
    .optional()
    .describe("Optional metadata for debugging/display"),
});

export type CommandPayload = z.infer<typeof CommandPayloadSchema>;

/**
 * Standardized error codes for better error handling
 * The UI should show nicer error banners based on these codes
 */
export enum RunnerErrorCode {
  SELECTOR_INVALID = "selector_invalid",
  ELEMENT_NOT_FOUND = "element_not_found",
  ELEMENT_NOT_VISIBLE = "element_not_visible",
  ELEMENT_NOT_ENABLED = "element_not_enabled",
  NAVIGATION_BLOCKED = "navigation_blocked",
  TIMEOUT = "timeout",
  INVALID_ARGUMENT = "invalid_argument",
  BROWSER_ERROR = "browser_error",
  NETWORK_ERROR = "network_error",
  SCRIPT_ERROR = "script_error",
  SECURITY_VIOLATION = "security_violation",
  CAPTCHA_REQUIRED = "captcha_required",
  CHALLENGE_DETECTED = "challenge_detected",
  UNKNOWN = "unknown",
}

/**
 * Result of executing a command
 * Sent back to Celery after each command execution
 */
export const RunResultSchema = z.object({
  id: z.string().describe("Command ID this result corresponds to"),
  verb: z.string().describe("The verb that was executed"),
  status: z.enum(["passed", "error"]).describe("Execution status"),
  error: z.string().optional().describe("Error message if status is error"),
  errorDetails: z
    .object({
      code: z.nativeEnum(RunnerErrorCode),
      message: z.string(),
      details: z.record(z.string(), z.unknown()).optional(),
    })
    .optional()
    .describe("Structured error information"),
  cacheKey: z.string().optional().describe("Element cache key if selector was cached"),
  store: z
    .record(z.string(), z.unknown())
    .optional()
    .describe("Variables to store from this step (e.g., STORE verb)"),
});

export type RunResult = z.infer<typeof RunResultSchema>;


/**
 * Enhanced error information for debugging
 */
export interface RunnerError {
  code: RunnerErrorCode;
  message: string;
  details?: {
    selector?: string;
    url?: string;
    timeout?: number;
    actualValue?: unknown;
    expectedValue?: unknown;
    suggestion?: string;
    [key: string]: unknown;
  };
}

/**
 * Frame event for observe stream
 */
export const FrameEventSchema = z.object({
  event: z.literal("frame"),
  data: z.string().describe("Base64 encoded frame data"),
  timestamp: z.number().describe("Unix timestamp in milliseconds"),
  width: z.number().describe("Frame width in pixels"),
  height: z.number().describe("Frame height in pixels"),
});

export type FrameEvent = z.infer<typeof FrameEventSchema>;

/**
 * Log event for observe stream
 */
export const LogEventSchema = z.object({
  event: z.literal("log"),
  level: z.enum(["log", "info", "warn", "error"]),
  message: z.string(),
  timestamp: z.number(),
  source: z.string().optional(),
});

export type LogEvent = z.infer<typeof LogEventSchema>;

/**
 * Network event for observe stream
 */
export const NetworkEventSchema = z.object({
  event: z.literal("network"),
  requestId: z.string(),
  type: z.enum(["request", "response", "failed"]),
  url: z.string(),
  method: z.string().optional(),
  status: z.number().optional(),
  timestamp: z.number(),
});

export type NetworkEvent = z.infer<typeof NetworkEventSchema>;

/**
 * Page reloaded event for crash recovery
 */
export const PageReloadedEventSchema = z.object({
  event: z.literal("pageReloaded"),
  timestamp: z.number(),
});

export type PageReloadedEvent = z.infer<typeof PageReloadedEventSchema>;

/**
 * All possible observe events
 */
export const ObserveEventSchema = z.union([
  FrameEventSchema,
  LogEventSchema,
  NetworkEventSchema,
  PageReloadedEventSchema,
]);

export type ObserveEvent = z.infer<typeof ObserveEventSchema>;

/**
 * Control message from WebSocket client
 */
export const ControlMessageSchema = z.object({
  type: z.enum([
    "execute",
    "dumpSteps",
    "dumpStepsFormatted",
    "screenshot",
    "startRecording",
    "stopRecording",
    "getRecordingStatus",
    "ping",
    "domSnapshot",
    "highlight",
  ]),
  payload: z.unknown().optional(),
  id: z.string().optional(),
  selector: z.string().optional(),
});

export type ControlMessage = z.infer<typeof ControlMessageSchema>;

/**
 * DumpSteps request schema
 */
export const DumpStepsReqSchema = z.object({
  type: z.literal("dumpSteps"),
});

export type DumpStepsReq = z.infer<typeof DumpStepsReqSchema>;

/**
 * DumpSteps response schema
 */
export const DumpStepsRespSchema = z.object({
  event: z.literal("dumpSteps"),
  data: z.array(z.any()), // Array of StoredStep objects
});

export type DumpStepsResp = z.infer<typeof DumpStepsRespSchema>;

/**
 * Handler interface that all verb handlers must implement
 */
export interface VerbHandler {
  verb: string;
  execute(cmd: CommandPayload, ctx: unknown): Promise<RunResult>;
}
