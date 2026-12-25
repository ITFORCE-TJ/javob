import { USER_ROLES } from '@javob/shared';
import { z } from 'zod';
import { emailSchema, newPasswordSchema, personNameSchema } from '../auth/auth.schemas';

export const createUserSchema = z.object({
  name: personNameSchema,
  email: emailSchema,
  role: z.enum(USER_ROLES),
  /** Temporary password the admin hands over; email invites come later. */
  password: newPasswordSchema,
});
export type CreateUserInput = z.infer<typeof createUserSchema>;

export const updateUserSchema = z
  .object({
    name: personNameSchema.optional(),
    role: z.enum(USER_ROLES).optional(),
    /** Password reset by an owner/admin: signs the user out everywhere. */
    password: newPasswordSchema.optional(),
    /** Takes part in automatic assignment (a user may change it for themselves). */
    isAvailable: z.boolean().optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), 'Nothing to update');
export type UpdateUserInput = z.infer<typeof updateUserSchema>;
