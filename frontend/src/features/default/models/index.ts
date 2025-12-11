import { z } from 'zod';

// Define Zod schemas for the default feature
export const defaultSchema = z.object({
  id: z.number(),
  name: z.string(),
  // Add more fields as needed
});

export type Default = z.infer<typeof defaultSchema>;

// Re-export types from the generated OpenAPI client
// These will be automatically generated when you run the OpenAPI generator
import type { SessionResponse, SessionUser, SessionOrganization, SessionMembership } from '@/generated';

export type {
  SessionResponse,
  SessionUser as User,
  SessionOrganization as Organization,
  SessionMembership as Membership,
};

// Export any additional model types or validation schemas here
