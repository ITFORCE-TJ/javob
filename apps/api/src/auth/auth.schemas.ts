import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, TENANT_SLUG_PATTERN } from '@javob/shared';
import { z } from 'zod';

export const emailSchema = z.string().trim().toLowerCase().pipe(z.email('Invalid email').max(254));

export const newPasswordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `At least ${PASSWORD_MIN_LENGTH} characters`)
  .max(PASSWORD_MAX_LENGTH, `At most ${PASSWORD_MAX_LENGTH} characters`);

export const personNameSchema = z.string().trim().min(1).max(100);

export const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(TENANT_SLUG_PATTERN, 'Latin letters, digits and dashes, 3-40 characters');

export const registerSchema = z.object({
  companyName: z.string().trim().min(2).max(120),
  slug: slugSchema.optional(),
  name: personNameSchema,
  email: emailSchema,
  password: newPasswordSchema,
});
export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email: emailSchema,
  // No length rules on login: old passwords must keep working if the rules change.
  password: z.string().min(1).max(1024),
  company: slugSchema.optional(),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const refreshSchema = z.object({ refreshToken: z.string().min(1).max(4096) });

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(1024),
  newPassword: newPasswordSchema,
});
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
