import { z } from 'zod';

// Browser control messages

export const SetViewportSchema = z.object({
  type: z.literal('runner.setViewport'),
  width: z.number(),
  height: z.number(),
  deviceScaleFactor: z.number().optional(),
});

export const SetUserAgentSchema = z.object({
  type: z.literal('runner.setUserAgent'),
  userAgent: z.string(),
});

export const SetGeolocationSchema = z.object({
  type: z.literal('runner.setGeolocation'),
  latitude: z.number(),
  longitude: z.number(),
  accuracy: z.number().optional(),
});

export const SetCookiesSchema = z.object({
  type: z.literal('runner.setCookies'),
  cookies: z.array(z.object({
    name: z.string(),
    value: z.string(),
    domain: z.string().optional(),
    path: z.string().optional(),
    expires: z.number().optional(),
    httpOnly: z.boolean().optional(),
    secure: z.boolean().optional(),
    sameSite: z.enum(['Strict', 'Lax', 'None']).optional(),
  })),
});

export const GetCookiesSchema = z.object({
  type: z.literal('runner.getCookies'),
});

export const ClearCookiesSchema = z.object({
  type: z.literal('runner.clearCookies'),
});

export const SetExtraHeadersSchema = z.object({
  type: z.literal('runner.setExtraHeaders'),
  headers: z.record(z.string()),
});

export const EmulateNetworkConditionsSchema = z.object({
  type: z.literal('runner.emulateNetworkConditions'),
  offline: z.boolean().optional(),
  downloadThroughput: z.number().optional(),
  uploadThroughput: z.number().optional(),
  latency: z.number().optional(),
});

// Type exports
export type SetViewport = z.infer<typeof SetViewportSchema>;
export type SetUserAgent = z.infer<typeof SetUserAgentSchema>;
export type SetGeolocation = z.infer<typeof SetGeolocationSchema>;
export type SetCookies = z.infer<typeof SetCookiesSchema>;
export type GetCookies = z.infer<typeof GetCookiesSchema>;
export type ClearCookies = z.infer<typeof ClearCookiesSchema>;
export type SetExtraHeaders = z.infer<typeof SetExtraHeadersSchema>;
export type EmulateNetworkConditions = z.infer<typeof EmulateNetworkConditionsSchema>;
