import { z } from 'zod';
import { ApiKeyCreate } from '@/generated';

export const ApiKeyCreateSchema = z.object({
  name: z.string().min(1, 'Name is required'),
  expires_at: z.date().nullable().optional(),
});
// Use the generated ApiKeyCreate type instead of creating a new one
// This ensures compatibility with the API client
export type ApiKeyCreateForm = ApiKeyCreate;
