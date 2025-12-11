import { z } from 'zod';

// Navigation messages

export const NavigateSchema = z.object({
  type: z.literal('runner.navigate'),
  url: z.string(),
  waitUntil: z.enum(['load', 'domcontentloaded', 'networkidle0', 'networkidle2']).optional(),
});

export const NavigatedSchema = z.object({
  type: z.literal('runner.navigated'),
  url: z.string(),
  success: z.boolean(),
  error: z.string().optional(),
});

export const ReloadSchema = z.object({
  type: z.literal('runner.reload'),
  hard: z.boolean().optional(),
});

export const GoBackSchema = z.object({
  type: z.literal('runner.goBack'),
});

export const GoForwardSchema = z.object({
  type: z.literal('runner.goForward'),
});

export const GetUrlSchema = z.object({
  type: z.literal('runner.getUrl'),
});

export const UrlResponseSchema = z.object({
  type: z.literal('runner.urlResponse'),
  url: z.string(),
});

// Type exports
export type Navigate = z.infer<typeof NavigateSchema>;
export type Navigated = z.infer<typeof NavigatedSchema>;
export type Reload = z.infer<typeof ReloadSchema>;
export type GoBack = z.infer<typeof GoBackSchema>;
export type GoForward = z.infer<typeof GoForwardSchema>;
export type GetUrl = z.infer<typeof GetUrlSchema>;
export type UrlResponse = z.infer<typeof UrlResponseSchema>;
