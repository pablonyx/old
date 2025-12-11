import { z } from 'zod';
import type { InviteCreate, InviteRead, Role } from '@/generated';

// Form validation schema for creating invites
export const InviteFormSchema = z.object({
  email: z.string().email('Please enter a valid email address'),
  role: z.enum(['owner', 'admin', 'member']).optional()
});

// Export typed version for forms
export type InviteForm = z.infer<typeof InviteFormSchema>;

// Schema for accepting an invite
export const InviteAcceptFormSchema = z.object({
  token: z.string().min(1, 'Token is required')
});

export type InviteAcceptForm = z.infer<typeof InviteAcceptFormSchema>;

// Re-export the generated types for convenience
export type { InviteRead, InviteCreate, Role };
