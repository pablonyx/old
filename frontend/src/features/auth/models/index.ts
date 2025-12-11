import { z } from 'zod';

// Login schema
export const LoginSchema = z.object({
  email: z.string().email('Valid email is required'),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  remember: z.boolean().optional(),
});

// Registration schema
export const RegisterSchema = z.object({
  email: z.string().email('Valid email is required'),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  confirmPassword: z.string().min(8, 'Password must be at least 8 characters'),
  first_name: z.string().min(1, 'First name is required'),
  last_name: z.string().min(1, 'Last name is required'),
  organization_name: z.string().min(1, 'Organization name is required'),
}).refine(data => data.password === data.confirmPassword, {
  message: 'Passwords do not match',
  path: ['confirmPassword'],
});

// Reset password request schema
export const ResetPasswordRequestSchema = z.object({
  email: z.string().email('Valid email is required'),
});

// Reset password schema
export const ResetPasswordSchema = z.object({
  password: z.string().min(8, 'Password must be at least 8 characters'),
  confirmPassword: z.string().min(8, 'Password must be at least 8 characters'),
  token: z.string(),
}).refine(data => data.password === data.confirmPassword, {
  message: 'Passwords do not match',
  path: ['confirmPassword'],
});

// Accept invitation schema
export const AcceptInviteSchema = z.object({
  token: z.string(),
  first_name: z.string().min(1, 'First name is required'),
  last_name: z.string().min(1, 'Last name is required'),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  confirmPassword: z.string().min(8, 'Password must be at least 8 characters'),
}).refine(data => data.password === data.confirmPassword, {
  message: 'Passwords do not match',
  path: ['confirmPassword'],
});

// 2FA verification schema
export const TwoFactorSchema = z.object({
  code: z.string().length(6, 'Code must be 6 digits'),
});

// Auth response schema
export const AuthResponseSchema = z.object({
  access_token: z.string(),
  token_type: z.string(),
  user: z.object({
    id: z.string(),
    email: z.string().email(),
    first_name: z.string().optional(),
    last_name: z.string().optional(),
    default_org_id: z.number().optional(),
  }),
  requires_two_factor: z.boolean().optional(),
});

// Export TypeScript types
export type LoginFormData = z.infer<typeof LoginSchema>;
export type RegisterFormData = z.infer<typeof RegisterSchema>;
export type ResetPasswordRequestData = z.infer<typeof ResetPasswordRequestSchema>;
export type ResetPasswordData = z.infer<typeof ResetPasswordSchema>;
export type AcceptInviteData = z.infer<typeof AcceptInviteSchema>;
export type TwoFactorData = z.infer<typeof TwoFactorSchema>;
export type AuthResponse = z.infer<typeof AuthResponseSchema>;

// Auth-related types and models
export interface AuthState {
  isAuthenticated: boolean;
  isLoading: boolean;
  error?: string;
}

export interface MagicAuthState {
  email?: string;
  sent: boolean;
  error?: string;
}
