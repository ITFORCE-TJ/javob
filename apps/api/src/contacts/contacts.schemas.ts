import { LANGUAGES } from '@javob/shared';
import { z } from 'zod';
import { tagsSchema } from '../common/tags';

export const listContactsSchema = z.object({
  /** Name, phone or channel handle. */
  q: z.string().trim().min(1).max(100).optional(),
  tag: z.string().trim().min(1).max(80).optional(),
  cursor: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export type ListContactsQuery = z.infer<typeof listContactsSchema>;

const nullableText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .transform((v) => (v ? v : null));

export const updateContactSchema = z
  .object({
    name: nullableText(120).optional(),
    phone: z
      .string()
      .trim()
      .max(32)
      .regex(/^\+?[\d\s()-]{0,31}$/, 'digits, spaces, +, ( ) and - only')
      .nullable()
      .transform((v) => (v ? v.replace(/[\s()-]/g, '') || null : null))
      .optional(),
    language: z.enum(LANGUAGES).nullable().optional(),
    tags: tagsSchema.optional(),
    notes: nullableText(4000).optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), 'Nothing to update');
export type UpdateContactInput = z.infer<typeof updateContactSchema>;

export const mergeContactSchema = z.object({ sourceId: z.uuid() });
export type MergeContactInput = z.infer<typeof mergeContactSchema>;
