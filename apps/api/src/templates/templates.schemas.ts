import { z } from 'zod';

const keywords = z
  .array(z.string().trim().min(1).max(100))
  .max(50)
  .transform((list) => [...new Set(list.map((k) => k.toLowerCase()))]);

const body = z
  .string()
  .trim()
  .max(4000)
  .nullish()
  .transform((v) => (v ? v : null));

export const createTemplateSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    triggerKeywords: keywords.default([]),
    bodyRu: body,
    bodyTg: body,
    priority: z.number().int().min(0).max(1000).default(0),
    isActive: z.boolean().default(true),
  })
  .refine((t) => t.bodyRu || t.bodyTg, {
    message: 'Write the text in Russian or Tajik',
    path: ['bodyRu'],
  });
export type CreateTemplateInput = z.infer<typeof createTemplateSchema>;

export const updateTemplateSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  triggerKeywords: keywords.optional(),
  bodyRu: body.optional(),
  bodyTg: body.optional(),
  priority: z.number().int().min(0).max(1000).optional(),
  isActive: z.boolean().optional(),
});
export type UpdateTemplateInput = z.infer<typeof updateTemplateSchema>;
