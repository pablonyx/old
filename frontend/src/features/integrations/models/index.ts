import { z } from 'zod';

// Integration type schema
export const IntegrationTypeSchema = z.enum([
  'github',
  'gitlab',
  'bitbucket',
  'slack',
  'discord',
  'jira',
  'zapier',
  'custom_webhook',
  'gmail',
]);

// Integration status schema
export const IntegrationStatusSchema = z.enum([
  'active',
  'inactive',
  'pending',
  'error',
]);

// Integration schema
export const IntegrationSchema = z.object({
  id: z.string(),
  name: z.string(),
  type: IntegrationTypeSchema,
  status: IntegrationStatusSchema,
  created_at: z.string(),
  last_used_at: z.string().nullable(),
  config: z.record(z.string(), z.any()).optional(),
  metadata: z.record(z.string(), z.any()).optional(),
});

// Integration create schema
export const IntegrationCreateSchema = z.object({
  name: z.string().min(1, 'Name is required'),
  type: IntegrationTypeSchema,
  config: z.record(z.string(), z.any()).optional(),
});

// Integration update schema
export const IntegrationUpdateSchema = z.object({
  name: z.string().optional(),
  status: IntegrationStatusSchema.optional(),
  config: z.record(z.string(), z.any()).optional(),
});

// GitHub integration config schema
export const GitHubIntegrationConfigSchema = z.object({
  repository_url: z.string().url('Must be a valid URL'),
  branch: z.string().optional(),
  access_token: z.string().optional(),
});

// Slack integration config schema
export const SlackIntegrationConfigSchema = z.object({
  webhook_url: z.string().url('Must be a valid URL'),
  channel: z.string().optional(),
  notify_on_success: z.boolean().optional(),
  notify_on_failure: z.boolean().optional(),
});

// Custom webhook integration config schema
export const CustomWebhookIntegrationConfigSchema = z.object({
  url: z.string().url('Must be a valid URL'),
  method: z.enum(['GET', 'POST', 'PUT']),
  headers: z.record(z.string(), z.string()).optional(),
  body_template: z.string().optional(),
});

// Gmail integration schema for UI validation
export const GmailIntegrationFormSchema = z.object({
  id: z.number(),
  organization_id: z.number(),
  user_id: z.number(),
  primary_email: z.string().email('Invalid email address'),
  enabled: z.boolean(),
  created_at: z.string(),
  updated_at: z.string(),
});

// Gmail integration create schema for UI validation
export const GmailIntegrationCreateFormSchema = z.object({
  user_id: z.number(),
  enabled: z.boolean().default(true),
});

// Gmail integration update schema for UI validation
export const GmailIntegrationUpdateFormSchema = z.object({
  user_id: z.number().optional(),
  enabled: z.boolean().optional(),
});

// Export TypeScript types
export type IntegrationType = z.infer<typeof IntegrationTypeSchema>;
export type IntegrationStatus = z.infer<typeof IntegrationStatusSchema>;
export type Integration = z.infer<typeof IntegrationSchema>;
export type IntegrationCreate = z.infer<typeof IntegrationCreateSchema>;
export type IntegrationUpdate = z.infer<typeof IntegrationUpdateSchema>;
export type GitHubIntegrationConfig = z.infer<typeof GitHubIntegrationConfigSchema>;
export type SlackIntegrationConfig = z.infer<typeof SlackIntegrationConfigSchema>;
export type CustomWebhookIntegrationConfig = z.infer<typeof CustomWebhookIntegrationConfigSchema>;

// Zod form schemas for Gmail integration
export type GmailIntegrationForm = z.infer<typeof GmailIntegrationFormSchema>;
export type GmailIntegrationCreateForm = z.infer<typeof GmailIntegrationCreateFormSchema>;
export type GmailIntegrationUpdateForm = z.infer<typeof GmailIntegrationUpdateFormSchema>;
