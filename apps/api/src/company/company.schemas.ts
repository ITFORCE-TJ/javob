import { ASSIGNMENT_MODES } from '@javob/shared';
import { z } from 'zod';

export const updateTeamSettingsSchema = z
  .object({
    assignmentMode: z.enum(ASSIGNMENT_MODES).optional(),
    maxOpenPerOperator: z.coerce.number().int().min(1).max(200).optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), 'Nothing to update');
/** DELETE /company: the owner types the company's address (slug) to confirm. */
export const deleteCompanySchema = z.object({ confirmSlug: z.string().trim().min(1).max(64) });
export type DeleteCompanyInput = z.infer<typeof deleteCompanySchema>;

export type UpdateTeamSettingsInput = z.infer<typeof updateTeamSettingsSchema>;
